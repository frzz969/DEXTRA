import type { AlertProvider } from '../../contracts/src/index.ts';

import {
  detectAlerts,
  type ApprovalFact,
  type AuditFact,
  type ConversationPlanFact,
  type DetectInput,
  type ExecutionFact,
  type MandateFact,
} from './detect.ts';
import { dispatchAlert, type DispatchOutcome } from './dispatch.ts';
import type { AlertTransport } from './transport.ts';

/**
 * One scan: read the backend, decide what is worth saying, say it.
 *
 * Source of truth is the FastAPI backend (SQLAlchemy), never the legacy JSON
 * store. `GET /alerts/plans` already returns exactly `ConversationPlanFact`
 * rows (plan_id/intent/created_at) for the caller tenant, so `plans` come
 * from there unchanged. The other inputs are mapped from the backend list
 * shapes onto the minimal facts `detect.ts` consumes (see there): fields the
 * backend does not return are omitted, never fabricated. Rows that cannot be
 * mapped honestly are skipped.
 *
 * Known mapping gaps, by design of the current backend payloads:
 * - Approvals: backend rows are decisions (approved/rejected/revision) with
 *   `decided_at`; there is no pending approval row, so `approval_pending`
 *   can never fire from this source until the backend exposes pending state.
 * - Mandates: backend status `issued`/`executing` maps to `active`; only
 *   `expires_at`/`plan_id`/`id` are consumed.
 * - Executions: backend status succeeded/failed/running/pending/blocked
 *   maps onto the result vocabulary; `executed_at` is finished_at, falling
 *   back to started_at. Rows without either timestamp are skipped.
 * - Audit: only `action_blocked` / `mandate_rejected` events are mapped;
 *   backend detail `{code, message}` becomes `{reason_code, reason}`.
 *
 * Any backend failure aborts the scan with a typed error (fail closed):
 * dispatching from a partial snapshot would silently miss alerts. No token
 * and no response body are ever included in errors or logs.
 *
 * Dispatching is sequential: sending in parallel would be faster and would
 * also be the fastest way to hit the provider's rate limit.
 */

export interface ScanInput {
  executions: readonly ExecutionFact[];
  mandates: readonly MandateFact[];
  approvals: readonly ApprovalFact[];
  audit: readonly AuditFact[];
  plans: readonly ConversationPlanFact[];
}

export interface ScanOptions {
  transport: AlertTransport;
  chatId: string;
  now?: Date;
  /** Injected in tests so a scan can run without the backend. */
  load?: () => Promise<ScanInput>;
  /** Test seam for the backend fetch; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  apiBase?: string;
  detect?: Omit<DetectInput, 'executions' | 'mandates' | 'approvals' | 'audit' | 'now' | 'plans'> & {
    plans?: readonly ConversationPlanFact[];
  };
  audit?: Parameters<typeof dispatchAlert>[1]['audit'];
  sleep?: Parameters<typeof dispatchAlert>[1]['sleep'];
  jitter?: Parameters<typeof dispatchAlert>[1]['jitter'];
}

export interface ScanResult {
  provider: AlertProvider;
  detected: number;
  accepted: number;
  suppressed: number;
  failed: number;
  /** Alerts whose dispatch threw. Reported, not swallowed. */
  errored: number;
  outcomes: DispatchOutcome[];
}

export class AlertsBackendError extends Error {
  readonly code: string;
  readonly status: number | null;
  constructor(code: string, message: string, status: number | null = null) {
    super(message);
    this.name = 'AlertsBackendError';
    this.code = code;
    this.status = status;
  }
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function parseableDate(value: string | undefined): string | undefined {
  return value !== undefined && Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** DEXTRA_OPS_TOKEN preferred (audit needs view_audit); agent token fallback. */
function bearerToken(): string {
  const token = process.env.DEXTRA_OPS_TOKEN ?? process.env.DEXTRA_AGENT_TOKEN;
  if (token === undefined || token === '') {
    throw new AlertsBackendError(
      'BACKEND_TOKEN_MISSING',
      'DEXTRA_OPS_TOKEN or DEXTRA_AGENT_TOKEN must be set for the alerts backend scan.',
    );
  }
  return token;
}

function resolveBase(apiBase?: string): string {
  return (apiBase ?? process.env.DEXTRA_API_URL ?? 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

async function backendGet(
  fetchImpl: typeof fetch,
  base: string,
  path: string,
  params: Record<string, string | number> = {},
): Promise<JsonObject> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) query.set(key, String(value));
  const qs = query.toString();
  const url = `${base}/api/v1${path}${qs === '' ? '' : `?${qs}`}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bearerToken()}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error instanceof AlertsBackendError) throw error;
    throw new AlertsBackendError('BACKEND_UNAVAILABLE', 'DEXTRA API gateway is unreachable.');
  }
  if (res.status === 401) {
    throw new AlertsBackendError('UNAUTHORIZED', 'DEXTRA API gateway rejected the caller token.', 401);
  }
  if (res.status === 403) {
    throw new AlertsBackendError('FORBIDDEN', 'DEXTRA API gateway denied this read for the caller scope.', 403);
  }
  if (!res.ok) {
    throw new AlertsBackendError(
      res.status === 404 ? 'NOT_FOUND' : 'BACKEND_ERROR',
      `DEXTRA API gateway returned HTTP ${res.status}.`,
      res.status,
    );
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new AlertsBackendError('BACKEND_ERROR', 'DEXTRA API gateway returned a non-JSON response.', res.status);
  }
  if (!isObject(data)) {
    throw new AlertsBackendError('BACKEND_ERROR', 'DEXTRA API gateway returned an unexpected response shape.', res.status);
  }
  return data;
}

function itemsOf(data: JsonObject, path: string): JsonObject[] {
  const items = data.items;
  if (!Array.isArray(items)) {
    throw new AlertsBackendError('BACKEND_ERROR', `DEXTRA API response for ${path} has no items array.`);
  }
  return items.filter(isObject);
}

async function fetchAll(
  fetchImpl: typeof fetch,
  base: string,
  path: string,
  params: Record<string, string | number>,
  pageSize: number,
  maxRows = 2000,
): Promise<JsonObject[]> {
  const items: JsonObject[] = [];
  let offset = 0;
  for (;;) {
    const page = itemsOf(await backendGet(fetchImpl, base, path, { ...params, limit: pageSize, offset }), path);
    items.push(...page);
    if (page.length < pageSize || items.length >= maxRows) return items.slice(0, maxRows);
    offset += pageSize;
  }
}

const EXECUTION_RESULT: Record<string, string> = {
  failed: 'failed',
  succeeded: 'sent',
  blocked: 'blocked',
  pending: 'queued',
  running: 'queued',
};

export function mapExecution(item: JsonObject): ExecutionFact | null {
  const resultStatus = str(item.status);
  const result = resultStatus !== undefined ? EXECUTION_RESULT[resultStatus] : undefined;
  const executionId = str(item.id);
  const mandateId = str(item.mandate_id);
  const actionId = str(item.action_id);
  const executedAt = parseableDate(str(item.finished_at) ?? str(item.started_at));
  if (result === undefined || executionId === undefined || mandateId === undefined || actionId === undefined || executedAt === undefined) {
    return null;
  }
  const fact: ExecutionFact = {
    execution_id: executionId,
    mandate_id: mandateId,
    action_id: actionId,
    result,
    executed_at: executedAt,
  };
  /* reason_code only when the backend actually reported one. */
  const reported = str(item.error);
  if (reported !== undefined) fact.reason_code = reported;
  return fact;
}

export function mapMandate(item: JsonObject): MandateFact | null {
  const mandateId = str(item.id);
  const planId = str(item.plan_id);
  const expiresAt = parseableDate(str(item.expires_at));
  const status = str(item.status);
  if (mandateId === undefined || planId === undefined || expiresAt === undefined || status === undefined) return null;
  return {
    mandate_id: mandateId,
    plan_id: planId,
    /* Backend lifecycle: issued/executing are the live states. */
    status: status === 'issued' || status === 'executing' ? 'active' : status,
    expires_at: expiresAt,
  };
}

const APPROVAL_STATUS: Record<string, string> = {
  approved: 'granted',
  rejected: 'rejected',
  revision: 'revision_requested',
};

export function mapApproval(item: JsonObject): ApprovalFact | null {
  const approvalId = str(item.id);
  const planId = str(item.plan_id);
  const issuedAt = parseableDate(str(item.decided_at));
  const decision = str(item.decision);
  const status = decision !== undefined ? APPROVAL_STATUS[decision] : undefined;
  if (approvalId === undefined || planId === undefined || issuedAt === undefined || status === undefined) return null;
  return { approval_id: approvalId, plan_id: planId, status, issued_at: issuedAt };
}

export function mapAudit(item: JsonObject): AuditFact | null {
  const type = str(item.event_type);
  if (type !== 'action_blocked' && type !== 'mandate_rejected') return null;
  const at = parseableDate(str(item.at));
  if (at === undefined) return null;
  const detail: Record<string, string> = {};
  if (isObject(item.detail)) {
    for (const [key, value] of Object.entries(item.detail)) {
      if (typeof value === 'string') detail[key] = value;
    }
  }
  /* Backend detail uses {code, message}; detect reads {reason_code, reason}. */
  if (detail.reason_code === undefined && detail.code !== undefined) detail.reason_code = detail.code;
  if (detail.reason === undefined && detail.message !== undefined) detail.reason = detail.message;
  const actionId = str(item.action_id) ?? detail.action_id;
  return {
    type,
    at,
    ...(str(item.plan_id) !== undefined ? { plan_id: str(item.plan_id) } : {}),
    ...(str(item.mandate_id) !== undefined ? { mandate_id: str(item.mandate_id) } : {}),
    ...(actionId !== undefined ? { action_id: actionId } : {}),
    detail,
  };
}

export function mapPlan(item: JsonObject): ConversationPlanFact | null {
  const planId = str(item.plan_id);
  const intent = str(item.intent);
  const createdAt = parseableDate(str(item.created_at));
  if (planId === undefined || intent === undefined || createdAt === undefined) return null;
  return { plan_id: planId, intent, created_at: createdAt };
}

function mapped<T>(items: readonly JsonObject[], map: (item: JsonObject) => T | null): T[] {
  const out: T[] = [];
  for (const item of items) {
    const value = map(item);
    if (value !== null) out.push(value);
  }
  return out;
}

export async function loadScanInputFromBackend(options: { fetchImpl?: typeof fetch; apiBase?: string } = {}): Promise<ScanInput> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = resolveBase(options.apiBase);
  const [executions, mandates, approvalsData, audit, plansData] = await Promise.all([
    fetchAll(fetchImpl, base, '/executions', { status: 'failed' }, 200),
    /* No status filter: backend lifecycle words are issued/executing/etc.,
       not the contract's `active`; filtering there would return nothing. */
    fetchAll(fetchImpl, base, '/mandates', {}, 200),
    backendGet(fetchImpl, base, '/approvals'),
    fetchAll(fetchImpl, base, '/audit-events', {}, 500),
    backendGet(fetchImpl, base, '/alerts/plans'),
  ]);
  return {
    executions: mapped(executions, mapExecution),
    mandates: mapped(mandates, mapMandate),
    approvals: mapped(itemsOf(approvalsData, '/approvals'), mapApproval),
    audit: mapped(audit, mapAudit),
    plans: mapped(itemsOf(plansData, '/alerts/plans'), mapPlan),
  };
}

export async function scanAndDispatch(options: ScanOptions): Promise<ScanResult> {
  const load =
    options.load ??
    (() => loadScanInputFromBackend({
      ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.apiBase !== undefined ? { apiBase: options.apiBase } : {}),
    }));
  const now = options.now ?? new Date();

  const input = await load();
  const alerts = detectAlerts({
    executions: input.executions,
    mandates: input.mandates,
    approvals: input.approvals,
    audit: input.audit,
    now,
    ...options.detect,
    plans: options.detect?.plans ?? input.plans,
  });

  const result: ScanResult = {
    provider: options.transport.name,
    detected: alerts.length,
    accepted: 0,
    suppressed: 0,
    failed: 0,
    errored: 0,
    outcomes: [],
  };

  for (const alert of alerts) {
    try {
      const outcome = await dispatchAlert(alert, {
        transport: options.transport,
        chatId: options.chatId,
        now: () => now,
        ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
        ...(options.apiBase !== undefined ? { apiBase: options.apiBase } : {}),
        ...(options.audit !== undefined ? { audit: options.audit } : {}),
        ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
        ...(options.jitter !== undefined ? { jitter: options.jitter } : {}),
      });
      result.outcomes.push(outcome);
      if (outcome.status === 'accepted_by_provider') result.accepted += 1;
      else if (outcome.status === 'suppressed_duplicate') result.suppressed += 1;
      else result.failed += 1;
    } catch {
      /*
       * One alert that cannot be dispatched must not stop the scan: the next
       * alert may be the critical one. The failure is counted here and the
       * attempt, if it happened at all, is already in the stderr log line.
       */
      result.errored += 1;
    }
  }

  return result;
}
