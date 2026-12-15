import { join } from 'node:path';

import { getOrgRules, getPlan, getMandate, saveMandate, getApproval, saveApproval, appendAudit, findPrecedents, listSpecialists, summarizeExecutions, listAlertDeliveries, summarizeAlertDeliveries, getStorePaths, createApprovalChallenge, consumeApprovalChallenge } from '../../../packages/store/src/index.ts';
import { apiGet, apiPost, fetchAllItems } from './api-client.ts';
import { AuditExportError, exportAuditLog } from '../../../packages/audit-export/src/index.ts';
import { canonicalSerialize, computePlanHash } from '../../../packages/contracts/src/hash.ts';
import { checkInjection } from '../../../packages/policy-engine/src/rules.ts';
import { calendarDate, parseIsoInstant, toIanaTimezone, zonedParts } from '../../../packages/office-agent/src/dates.ts';
import { issueMandate } from '../../../packages/mandate-engine/src/issue.ts';
import { revokeMandate } from '../../../packages/mandate-engine/src/revoke.ts';
import { executeAction } from '../../../packages/executor/src/execute.ts';
import { OrgSchema } from '../../../packages/contracts/src/index.ts';
import type { Plan, Approval, Mandate } from '../../../packages/contracts/src/index.ts';
import { handleOfficeAgentTool } from '../../../packages/office-agent/src/integration.ts';
import { parseIntent } from '../../../packages/office-agent/src/intent.ts';
import { resolveChatRequest } from '../../../packages/office-agent/src/state.ts';
import { isAllowed, callerContext, resolvePrincipal, type Scope } from './auth.ts';

/**
 * Batas halaman, ditegakkan di server.
 *
 * 500, bukan 100 seperti di desain: dashboard yang sudah ada meminta 200 untuk
 * daftar dan 500 untuk audit log. Batas yang lebih rendah akan memotong data
 * yang hari ini terlihat — perubahan perilaku yang tidak diminta siapa pun.
 * Explorer meminta 25 per halaman, jadi batas ini tidak pernah mendekat.
 *
 * Yang penting bukan angkanya, melainkan bahwa angkanya ada. Tanpa batas,
 * `limit` dari klien adalah cara memuat seluruh berkas ke memori server.
 *
 * Batas yang jujur: ini mencegah satu permintaan yang tak terbatas, bukan
 * mencegah klien berwenang mengambil 500 baris berulang kali. Yang terakhir
 * hanya bisa dibatasi oleh autentikasi, bukan oleh angka ini.
 */
const MAX_PAGE_LIMIT = 500;

/**
 * Batas panjang kata kunci.
 *
 * Bukan angka keramat — 200 karakter jauh melebihi id, nama, atau potongan
 * pesan yang masuk akal untuk dicari. Yang dicegah adalah satu permintaan yang
 * membawa string sepanjang beberapa megabyte lalu di-`toLowerCase()` dan
 * dicocokkan ke setiap baris: biayanya tumbuh sebanding dengan panjang kueri
 * dikali jumlah baris, dan tidak ada yang membatasinya sebelum ini.
 *
 * Dilebihkan berarti DITOLAK, bukan dipotong. Memotong kueri diam-diam
 * mengubah arti pencarian dan mengembalikan hasil yang bukan hasil.
 */
const MAX_QUERY_LENGTH = 200;

interface PageArgs {
  limit: number;
  offset: number;
  q: string | null;
}

interface ToolError {
  ok: false;
  error: { code: string; message: string };
}

function invalidArgument(message: string): ToolError {
  return { ok: false, error: { code: 'INVALID_ARGUMENT', message } };
}

/**
 * Validasi argumen baca sebelum satu baris pun disentuh.
 *
 * Sebelumnya argumen bertipe salah diabaikan diam-diam: `q: 123` menjadi "tanpa
 * filter", sehingga pemanggil menerima seluruh isi dan membacanya sebagai
 * "semuanya cocok". `limit: -1` bahkan berarti "semua baris" — jalan pintas
 * yang membatalkan batas halaman yang justru ditambahkan untuk mencegahnya.
 * Jawaban yang salah lebih berbahaya daripada galat yang jelas.
 */
function pageArgsError(args: any): ToolError | null {
  const q = args?.q;
  if (q !== undefined && q !== null) {
    if (typeof q !== 'string') return invalidArgument('q must be a string.');
    if (q.length > MAX_QUERY_LENGTH) {
      return invalidArgument(`q must be at most ${MAX_QUERY_LENGTH} characters (received ${q.length}).`);
    }
  }

  const limit = args?.limit;
  if (limit !== undefined && limit !== null) {
    if (typeof limit !== 'number' || !Number.isFinite(limit)) {
      return invalidArgument('limit must be a finite number.');
    }
    /* `limit: -1` used to mean "everything". It no longer does: an unbounded
       read is the exact failure the page cap exists to prevent. */
    if (limit < 1) return invalidArgument('limit must be at least 1.');
  }

  const offset = args?.offset;
  if (offset !== undefined && offset !== null) {
    if (typeof offset !== 'number' || !Number.isFinite(offset)) {
      return invalidArgument('offset must be a finite number.');
    }
    if (offset < 0) return invalidArgument('offset must not be negative.');
  }

  return null;
}

function readPageArgs(args: any, defaultLimit: number): PageArgs {
  const rawLimit = typeof args?.limit === 'number' ? Math.floor(args.limit) : defaultLimit;
  const limit = Math.min(Math.max(rawLimit, 1), MAX_PAGE_LIMIT);
  const rawOffset = typeof args?.offset === 'number' ? Math.floor(args.offset) : 0;
  const offset = Math.max(rawOffset, 0);
  const rawQ = typeof args?.q === 'string' ? args.q.trim().toLowerCase() : '';
  return { limit, offset, q: rawQ === '' ? null : rawQ };
}

/**
 * Resource scope: a scope grants a *kind* of action, never a *record*.
 *
 * Before this, `execute_action` and `revoke_mandate` looked the mandate up by id
 * and acted on it. Any holder of the `ops` token could therefore execute or
 * revoke every mandate in the workspace — including mandates belonging to a
 * different principal. Authorization answered "may this token execute?" and
 * never "may it execute *this*?".
 *
 * The rule, deliberately narrow:
 *   - no principal bound to the token  -> refused (nothing is anonymous)
 *   - mandate has an owner             -> execute: owner only
 *                                         revoke : owner or issuer
 *   - mandate predates the field       -> issuer only
 *
 * Revocation is wider than execution on purpose: withdrawing authority is the
 * grantor's right, using it is not.
 */
async function mandateAccess(
  mandate: Mandate,
  scope: Scope,
  mode: 'execute' | 'revoke',
): Promise<{ ok: true; principalId: string } | { ok: false; error: { code: string; message: string } }> {
  const principal = await resolvePrincipal(scope);
  if (!principal) {
    return {
      ok: false,
      error: {
        code: 'MANDATE_NOT_OWNED',
        message: 'No principal is bound to this token. A mandate cannot be used anonymously.',
      },
    };
  }

  const owner = mandate.owner_principal_id;
  const isOwner = owner !== undefined && owner === principal.principal_id;
  const isIssuer = mandate.issued_by === principal.principal_id;
  const allowed = owner === undefined ? isIssuer : mode === 'revoke' ? isOwner || isIssuer : isOwner;

  if (!allowed) {
    return {
      ok: false,
      error: {
        code: 'MANDATE_NOT_OWNED',
        message:
          `Mandate ${mandate.mandate_id} belongs to ${owner ?? 'its issuer'}, ` +
          `not to ${principal.principal_id}. Scope "${scope}" does not grant access to another principal's record.`,
      },
    };
  }
  return { ok: true, principalId: principal.principal_id };
}

/**
 * Id event audit yang unik di dalam satu proses.
 *
 * `evt_${Date.now()}` saja bertabrakan bila dua event ditulis pada milidetik
 * yang sama — dan pembuatan plan beruntun memang melakukannya. `event_id`
 * adalah cara menemukan satu event; dua event berid sama membuat "temukan event
 * ini" tidak punya jawaban tunggal.
 */
let eventSequence = 0;
function nextEventId(): string {
  eventSequence += 1;
  return `evt_${Date.now()}_${eventSequence}`;
}

/**
 * Read-path adapter (MCP unification step 3): backend rows are reshaped to
 * the TS contract field names tool clients already read. Fields the backend
 * does not expose are omitted, never fabricated — e.g. office plans carry
 * no intent/org/requester in the serializer, and mandate serializer exposes
 * neither plan_hash nor nonce/signature. Backend-only facts that the
 * contract has a place for are preserved there (audit `detail`, execution
 * `evidence.note`); backend status vocabularies are translated to the
 * contract enums, which loses some distinctions (issued vs approved both
 * read as `active`) — noted here rather than hidden.
 */
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function prefixedPlanHash(value: unknown): string | undefined {
  const hash = str(value);
  if (hash === undefined) return undefined;
  return hash.startsWith('sha256:') ? hash : `sha256:${hash}`;
}

const PLAN_STATUS_TO_CONTRACT: Record<string, string> = {
  received: 'DRAFT',
  approved: 'READY',
  partially_approved: 'NEEDS_REVIEW',
  rejected: 'BLOCKED',
};
const CONTRACT_PLAN_STATUS_TO_BACKEND: Record<string, string> = {
  DRAFT: 'received',
  READY: 'approved',
  NEEDS_REVIEW: 'partially_approved',
  BLOCKED: 'rejected',
};

function mapPlan(row: any): any {
  const rawStatus = str(row?.status) ?? '';
  const mapped: any = {
    plan_id: row?.plan_id,
    request_id: row?.request_id,
    created_at: row?.created_at,
    status: PLAN_STATUS_TO_CONTRACT[rawStatus] ?? rawStatus,
    // Backend serializer drops source/document, so no intent text exists.
    intent: '',
    actions: Array.isArray(row?.actions) ? row.actions : [],
    findings: Array.isArray(row?.findings) ? row.findings : [],
  };
  const hash = prefixedPlanHash(row?.plan_hash);
  if (hash !== undefined) mapped.plan_hash = hash;
  return mapped;
}

const MANDATE_STATUS_TO_CONTRACT: Record<string, string> = {
  issued: 'active',
  approved: 'active',
  executing: 'active',
};

function mapMandate(row: any): any {
  const rawStatus = str(row?.status) ?? '';
  const mapped: any = {
    mandate_id: row?.id,
    plan_id: row?.plan_id,
    approval_id: row?.approval_id ?? '',
    issued_at: row?.issued_at,
    expires_at: row?.expires_at,
    allowed_action_ids: str(row?.action_id) ? [row.action_id] : [],
    allowed_action_types: str(row?.action_type) ? [row.action_type] : [],
    status: MANDATE_STATUS_TO_CONTRACT[rawStatus] ?? rawStatus,
    issued_by: str(row?.approver_id) ?? '',
  };
  const owner = str(row?.owner_principal_id);
  if (owner !== undefined) mapped.owner_principal_id = owner;
  return mapped;
}

const EXECUTION_STATUS_TO_CONTRACT: Record<string, string> = {
  succeeded: 'sent',
  failed: 'failed',
  running: 'queued',
  pending: 'queued',
  blocked: 'blocked',
};

function parseResultJson(row: any): any {
  const raw = row?.result;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === 'object' ? raw : {};
}

function mapExecution(row: any): any {
  const rawStatus = str(row?.status) ?? '';
  const result = parseResultJson(row);
  const evidence: any = { provider: str(result.provider) ?? str(row?.adapter) ?? 'outbox' };
  if (str(result.result_id)) evidence.result_id = result.result_id;
  if (str(result.path)) evidence.outbox_path = result.path;
  evidence.note = `backend_status:${rawStatus}`;
  const mapped: any = {
    execution_id: row?.id,
    mandate_id: row?.mandate_id,
    action_id: row?.action_id,
    result: EXECUTION_STATUS_TO_CONTRACT[rawStatus] ?? 'queued',
    reason_code: str(result.code) ?? null,
    evidence,
  };
  if (str(row?.started_at)) mapped.executed_at = row.started_at;
  if (typeof row?.duration_ms === 'number') {
    mapped.usage = {
      provider: evidence.provider,
      model: null,
      tokens_in: null,
      tokens_out: null,
      cost_usd: null,
      latency_ms: row.duration_ms,
    };
  }
  return mapped;
}

const AUDIT_ACTOR_TO_CONTRACT: Record<string, string> = {
  agent: 'agent',
  dashboard: 'dashboard',
  executor: 'executor',
  service: 'service',
  user: 'dashboard',
  ops: 'executor',
  system: 'service',
};

function mapAuditEvent(row: any): any {
  const rawType = str(row?.event_type) ?? '';
  const rawActor = str(row?.actor) ?? '';
  const detail: Record<string, string> = {};
  const rawDetail = row?.detail && typeof row.detail === 'object' ? row.detail : {};
  for (const [key, value] of Object.entries(rawDetail)) {
    detail[key] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  // Contract `detail` is string-valued; raw backend facets that have no
  // contract field of their own are preserved here instead of dropped.
  if (rawActor !== '' && AUDIT_ACTOR_TO_CONTRACT[rawActor] !== undefined && AUDIT_ACTOR_TO_CONTRACT[rawActor] !== rawActor) {
    detail._actor_raw = rawActor;
  }
  if (str(row?.action)) detail._action = row.action as string;
  if (str(row?.resource)) detail._resource = row.resource as string;
  if (str(row?.decision)) detail._decision = row.decision as string;
  if (str(row?.scope)) detail._scope = row.scope as string;
  if (typeof row?.seq === 'number') detail._seq = String(row.seq);
  if (str(row?.correlation_id)) detail._correlation_id = row.correlation_id as string;
  const mapped: any = {
    event_id: row?.id,
    at: row?.at,
    type: rawType,
    actor: AUDIT_ACTOR_TO_CONTRACT[rawActor] ?? 'service',
    detail,
  };
  if (str(row?.plan_id)) mapped.plan_id = row.plan_id;
  if (str(row?.mandate_id)) mapped.mandate_id = row.mandate_id;
  if (str(row?.execution_id)) mapped.action_id = row.execution_id;
  if (str(rawDetail.plan_hash)) mapped.plan_hash = rawDetail.plan_hash;
  if (str(rawDetail.code)) mapped.reason_code = rawDetail.code;
  if (str(row?.entry_hash)) mapped.hash = row.entry_hash;
  return mapped;
}

function apiToolError(res: { code: string; message: string }): ToolError {
  return { ok: false, error: { code: res.code, message: res.message } };
}

/**
 * Write-path adapter (MCP unification step 4): MCP PlanAction drafts
 * `{action_id, action_type, target, schedule, content, risk}` -> backend
 * actions `{action_id, action_type, params, source_ref}`.
 *
 * Mapping (keys are the ones the web intake + execution/feeds already read:
 * apps/web office-agent actions.ts, [planId]/view-model.ts, backend router
 * `_build_plan`, governance approval `_recipients_from_params`/`_parse_at`):
 *   send_email/send_message   params.to (target masked/address/email/to),
 *                             params.subject = content.subject,
 *                             params.body = content.body
 *   create_calendar_event     params.title = content.subject,
 *                             params.start = schedule.start_at,
 *                             params.end_at/timezone from schedule
 *   create_task               params.title = content.subject,
 *                             params.detail = content.body
 *   all types                 params.target / params.schedule / params.content
 *                             preserved nested (view-model consumes these),
 *                             params.channel = target.channel,
 *                             params.timezone = schedule.timezone,
 *                             params.risk = risk
 * A pre-existing backend-shaped `params` on the incoming action is kept as
 * the base and only missing canonical keys are filled.
 */
function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBackendAction(rawAction: any, index: number): any {
  const raw = isRecord(rawAction) ? rawAction : {};
  const target = isRecord(raw.target) ? raw.target : null;
  const schedule = isRecord(raw.schedule) ? raw.schedule : null;
  const content = isRecord(raw.content) ? raw.content : null;
  const params: Record<string, any> = isRecord(raw.params) ? { ...raw.params } : {};
  const actionType = typeof raw.action_type === 'string' ? raw.action_type : '';

  if (target) params.target = target;
  if (schedule) params.schedule = schedule;
  if (content) params.content = content;

  const to =
    params.to ?? target?.masked_address ?? target?.address ?? target?.email ?? target?.to;
  if (to !== undefined && params.to === undefined) params.to = to;
  if (params.subject === undefined && content?.subject !== undefined) params.subject = content.subject;
  if (params.body === undefined && content?.body !== undefined) params.body = content.body;
  if (params.title === undefined && content?.subject !== undefined) params.title = content.subject;
  if (params.detail === undefined && actionType === 'create_task' && content?.body !== undefined) {
    params.detail = content.body;
  }
  const start = schedule?.start_at ?? schedule?.start;
  if (params.start === undefined && start !== undefined) params.start = start;
  if (params.end_at === undefined && schedule?.end_at !== undefined) params.end_at = schedule.end_at;
  const timezone = schedule?.timezone ?? schedule?.tz;
  if (params.timezone === undefined && timezone !== undefined) params.timezone = timezone;
  if (params.channel === undefined && target?.channel !== undefined) params.channel = target.channel;
  if (params.risk === undefined && raw.risk !== undefined) params.risk = raw.risk;

  return {
    action_id:
      typeof raw.action_id === 'string' && raw.action_id !== ''
        ? raw.action_id
        : `action_${String(index + 1).padStart(3, '0')}`,
    action_type: actionType,
    params,
    source_ref: isRecord(raw.source_ref) ? raw.source_ref : { origin: 'mcp_create_plan' },
  };
}

function canonicalActions(actions: any): string {
  // Existing backend rows round-trip through JSON; canonicalSerialize makes
  // the comparison key-order independent.
  return canonicalSerialize(actions);
}

function planAlreadyExists(planId: string, requestId: string): ToolError {
  return {
    ok: false,
    error: {
      code: 'PLAN_ALREADY_EXISTS',
      message:
        `Plan ${planId} already exists for request_id "${requestId}" with different content. ` +
        'A request_id is an idempotency key, not an update channel; send a new request_id instead.',
    },
  };
}

/** Recipient strings from params/action, in the shapes view-model + approval read. */
function recipientsOf(rawAction: any, backendParams: Record<string, any>): string[] {
  const out: string[] = [];
  const push = (value: unknown): void => {
    if (typeof value === 'string' && value !== '') out.push(value);
    else if (Array.isArray(value)) value.forEach(push);
    else if (isRecord(value)) {
      const address = value.masked_address ?? value.address ?? value.email ?? value.to;
      if (typeof address === 'string' && address !== '') out.push(address);
      else if (typeof value.contact_id === 'string' && value.contact_id !== '') out.push(value.contact_id);
    }
  };
  for (const key of ['recipients', 'to', 'recipient', 'emails', 'attendees', 'cc']) push(backendParams[key]);
  push(backendParams.target);
  push(rawAction?.target);
  return [...new Set(out)];
}

/** All human-text fields of an action, for the injection detector. */
function actionText(rawAction: any, backendParams: Record<string, any>): string {
  const parts: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === 'string') parts.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (isRecord(value)) Object.values(value).forEach(collect);
  };
  for (const key of ['body', 'content', 'detail', 'text', 'message', 'subject', 'title']) {
    collect(backendParams[key]);
  }
  collect(rawAction?.content);
  collect(rawAction?.intent);
  return parts.join(' ');
}

function scheduleOf(rawAction: any, backendParams: Record<string, any>): { at: string | null; timezone: string | null } {
  const schedule = isRecord(backendParams.schedule) ? backendParams.schedule : isRecord(rawAction?.schedule) ? rawAction.schedule : {};
  const atRaw =
    schedule.start_at ?? schedule.start ?? schedule.at ??
    backendParams.start ?? backendParams.start_at ?? backendParams.at ?? backendParams.due_at;
  const tzRaw = schedule.timezone ?? schedule.tz ?? backendParams.timezone ?? backendParams.tz;
  return {
    at: typeof atRaw === 'string' && atRaw !== '' ? atRaw : null,
    timezone:
      typeof tzRaw === 'string' && tzRaw !== '' ? (toIanaTimezone(tzRaw) ?? tzRaw) : null,
  };
}

export async function handleTool(name: string, args: any, scope: string, bearerToken?: string): Promise<any> {
  const token = bearerToken ?? '';
  /*
   * Defense in depth. handleRpc already refuses a disallowed tool, but this
   * function is the only place that actually runs an operation, and until now
   * it accepted a `scope` argument it never read. Any future caller that reached
   * the handler directly (an internal job, a new transport, a test) would have
   * bypassed authorization completely. Re-asserting here makes the handler safe
   * on its own rather than safe only when called the expected way.
   */
  if (scope !== 'agent' && scope !== 'ops') {
    return { ok: false, error: { code: 'UNAUTHORIZED', message: 'No scope resolved for this call.' } };
  }
  if (!isAllowed(scope, name)) {
    return {
      ok: false,
      error: { code: 'ACTION_NOT_ALLOWED', message: `Tool ${name} is not available to scope ${scope}.` },
    };
  }

  switch (name) {
    case 'get_caller_context': {
      const ctx = await callerContext(scope as Scope, token);
      if (!ctx) {
        return {
          ok: false,
          error: { code: 'BACKEND_UNAVAILABLE', message: 'DEXTRA API gateway did not return caller context for this token.' },
        };
      }
      return { ok: true, data: ctx };
    }
    case 'get_org_rules': {
      const org = await getOrgRules();
      return { ok: true, data: org };
    }
    case 'find_precedent': {
      const result = await findPrecedents({ subject: args.subject, context: args.context ?? '' });
      return { ok: true, data: result };
    }
    case 'create_plan': {
      /*
       * Step 4: writes go through FastAPI, not the JSON store.
       * - `org_id` is accepted and ignored: tenant/org come from the caller
       *   token server-side, never from client args (see AGENTS.md sec. 4/5).
       * - `plan_id` defaults to the legacy derivation (`req_x` -> `plan_x`).
       * - `intent`/`assignee_id` have no backend column; they are kept in
       *   `source` so nothing is silently dropped. Assignee existence is no
       *   longer store-validated here — the authenticated caller is the
       *   principal the backend records.
       * - Backend `findings` start empty: findings are validate_plan's job
       *   now, and client-supplied findings are self-attested (AGENTS.md
       *   known gap 6). The backend audit row replaces the old store audit.
       */
      const requestId = typeof args?.request_id === 'string' ? args.request_id : '';
      if (requestId.length < 4 || requestId.length > 96) {
        return invalidArgument('request_id is required and must be 4-96 characters.');
      }
      if (!Array.isArray(args?.actions) || args.actions.length < 1 || args.actions.length > 50) {
        return invalidArgument('actions must be an array of 1-50 actions.');
      }
      const actions = args.actions.map((a: any, i: number) => toBackendAction(a, i));
      const badAction = actions.find((a: any) => a.action_type === '');
      if (badAction) return invalidArgument('each action requires a non-empty action_type.');
      const planId =
        typeof args?.plan_id === 'string' && args.plan_id !== ''
          ? args.plan_id
          : `plan_${requestId.replace(/^req_/, '')}`;
      const payload = {
        request_id: requestId,
        plan_id: planId,
        source: {
          origin: 'mcp_create_plan',
          ...(typeof args?.intent === 'string' && args.intent !== '' ? { intent: args.intent } : {}),
          ...(typeof args?.assignee_id === 'string' && args.assignee_id !== '' ? { assignee_id: args.assignee_id } : {}),
        },
        document: {},
        actions,
        findings: [],
        validation: { origin: 'mcp_create_plan' },
      };

      /*
       * Content-conflict idempotency, preserved MCP-side: the backend is
       * idempotent by request_id and returns the existing row even when the
       * content differs, so compare canonical actions first. Same content
       * replays without a POST; different content is an error, never an
       * update. A failed/absent pre-check falls through to POST, where the
       * returned row is compared again (closes the race between check+POST).
       */
      const submitted = canonicalActions(actions);
      const existing = await apiGet(scope as Scope, token, `/office-agent/plans/${encodeURIComponent(planId)}`);
      if (existing.ok) {
        if (canonicalActions(existing.data?.actions ?? []) === submitted) {
          return { ok: true, data: { plan: mapPlan(existing.data), idempotent_replay: true } };
        }
        return planAlreadyExists(planId, requestId);
      }

      const res = await apiPost(scope as Scope, token, '/office-agent/plans', payload);
      if (!res.ok) return apiToolError(res);
      if (canonicalActions(res.data?.actions ?? []) !== submitted) {
        return planAlreadyExists(planId, requestId);
      }
      return { ok: true, data: { plan: mapPlan(res.data) } };
    }
    case 'office_agent_run': {
      /*
       * Prinsipal datang dari token, bukan dari argumen - alasan yang sama
       * dengan create_plan. org rules dibaca dari store supaya org_id yang
       * dipakai adalah org yang nyata, bukan yang dikirim pemanggil.
       *
       * Sebelum masuk pipeline, teks bebas dinormalisasi secara deterministik:
       * jam/durasi/zona yang tertulis menjadi asumsi eksplisit, sehingga alur
       * klarifikasi tidak menanyakan ulang hal yang sudah disebut. Asumsi dari
       * pemanggil tetap menang atas tebakan parser.
       */
      const org = await getOrgRules();
      const principal = await resolvePrincipal(scope as Scope);
      const requestedRequestId = typeof args?.request_id === 'string' ? args.request_id : '';
      const chatKey =
        typeof args?.chat_id === 'string'
          ? args.chat_id.trim()
          : typeof args?.chat_id === 'number'
            ? String(args.chat_id)
            : '';

      /* Satu chat = satu request. Request id pertama yang diajukan adapter
         disimpan; pesan susulan memakai id itu lagi sehingga sesi klarifikasi
         dan plan yang sama dilanjutkan, bukan diduplikasi. */
      const requestId =
        chatKey !== '' && requestedRequestId !== ''
          ? await resolveChatRequest(chatKey, requestedRequestId)
          : requestedRequestId;

      const parsed = typeof args?.instruction === 'string' ? parseIntent(args.instruction) : null;
      const callerAssumptions =
        args?.assumptions !== null && typeof args?.assumptions === 'object' ? args.assumptions : {};
      const assumptions = { ...(parsed?.assumptions ?? {}), ...callerAssumptions };

      const toolArgs = {
        ...args,
        request_id: requestId,
        ...(parsed === null ? {} : { instruction: parsed.instruction }),
        ...(Object.keys(assumptions).length === 0 ? {} : { assumptions }),
      };

      return handleOfficeAgentTool(toolArgs, {
        scope: scope as 'agent' | 'ops',
        principal_id: principal?.principal_id ?? null,
        org_id: org.org_id,
      });
    }
    case 'validate_plan': {
      /*
       * Behavior fix (step 4): validation MUST NOT persist. The old handler
       * called the store save for the validated plan, so merely validating a
       * draft wrote it to the JSON store. Now this tool only POSTs each action to the backend
       * policy evaluator and returns findings. (The evaluator endpoint
       * records its own PolicyEvaluation audit row server-side; no plan is
       * created or updated.)
       *
       * `contains_injection` is computed here in the adapter with the
       * existing TS policy-engine detector (checkInjection, pure/no store)
       * over the action text, then sent to the backend. Those patterns are
       * minimal — authoritative server-side detection from document text is
       * the follow-up (AGENTS.md known gap 6); the boolean is evidence for
       * the evaluator, not trust in the client.
       *
       * `is_holiday` / `is_friday_prayer` are derived from the action
       * schedule date+timezone with the office-agent date helpers when both
       * are present. The holiday list / prayer window still come from the
       * org-rules read (no backend org endpoint exists yet); when date,
       * timezone, or calendar data is underivable, both flags are false AND
       * the reason is named in `evidence.notes` — never silently.
       */
      const inputPlan = isRecord(args?.plan) ? args.plan : {};
      const rawActions: any[] = Array.isArray(inputPlan.actions) ? inputPlan.actions : [];
      const backendActions = rawActions.map((a: any, i: number) => toBackendAction(a, i));

      let org: any = null;
      try {
        org = await getOrgRules();
      } catch {
        org = null;
      }
      const holidays: string[] = Array.isArray(org?.holidays) ? org.holidays : [];
      const prayer: any = isRecord(org?.friday_prayer) ? org.friday_prayer : null;

      const findings: any[] = [];
      const evidenceActions: any[] = [];
      let sawDeny = false;
      let sawReview = false;

      for (let i = 0; i < rawActions.length; i++) {
        const rawAction = rawActions[i];
        const backend = backendActions[i];
        const params = backend.params as Record<string, any>;
        const recipients = recipientsOf(rawAction, params);
        const text = actionText(rawAction, params);
        const injectionFinding = checkInjection({
          intent: typeof inputPlan.intent === 'string' ? inputPlan.intent : '',
          actions: [{
            action_id: backend.action_id,
            action_type: backend.action_type,
            target: { contact_id: 'validation', display_name: 'validation', channel: 'email', masked_address: 'validation' },
            schedule: { start_at: '2026-01-01T00:00:00+07:00', timezone: 'Asia/Jakarta', all_day: false },
            content: { body: text, locale: 'id-ID' },
            risk: 'low',
          }],
        } as any);
        const containsInjection = injectionFinding !== null;

        const { at, timezone } = scheduleOf(rawAction, params);
        const notes: string[] = [];
        let isHoliday = false;
        let isFridayPrayer = false;
        const instant = at !== null ? parseIsoInstant(at) : null;
        if (at === null || instant === null || timezone === null) {
          notes.push('schedule_underivable: is_holiday/is_friday_prayer sent as false (no parseable schedule date+timezone)');
        } else {
          try {
            const zoned = zonedParts(instant, timezone);
            const dateKey = calendarDate(instant, timezone);
            if (holidays.length > 0 || org === null) {
              isHoliday = holidays.includes(dateKey);
              if (org === null) notes.push('holiday_calendar_unavailable: org rules unreadable, is_holiday=false assumed');
            } else {
              notes.push('holiday_calendar_unavailable: org holidays empty/unreadable, is_holiday=false assumed');
            }
            if (zoned.weekday === 5) {
              if (prayer && typeof prayer.start === 'string' && typeof prayer.end === 'string') {
                const minutes = zoned.hour * 60 + zoned.minute;
                const [sh, sm] = prayer.start.split(':').map(Number);
                const [eh, em] = prayer.end.split(':').map(Number);
                isFridayPrayer = minutes >= (sh ?? 0) * 60 + (sm ?? 0) && minutes <= (eh ?? 0) * 60 + (em ?? 0);
              } else {
                notes.push('friday_prayer_window_unavailable: org prayer window unreadable, is_friday_prayer=false assumed');
              }
            }
          } catch {
            notes.push('schedule_underivable: timezone not usable by Intl, is_holiday/is_friday_prayer sent as false');
          }
        }

        const res = await apiPost(scope as Scope, token, '/policies/evaluate', {
          action_type: backend.action_type,
          recipients,
          recipient_count: recipients.length || 1,
          plan_id: typeof inputPlan.plan_id === 'string' ? inputPlan.plan_id : '',
          ...(at !== null ? { at } : {}),
          is_holiday: isHoliday,
          is_friday_prayer: isFridayPrayer,
          contains_injection: containsInjection,
        });
        // Fail closed: an unreachable/denied evaluator is not an "allow".
        if (!res.ok) return apiToolError(res);

        const decision = typeof res.data?.decision === 'string' ? res.data.decision : 'review';
        if (decision === 'deny') sawDeny = true;
        else if (decision === 'review') sawReview = true;
        const backendFindings: any[] = Array.isArray(res.data?.findings) ? res.data.findings : [];
        for (const f of backendFindings) {
          findings.push({
            code: typeof f?.code === 'string' ? f.code : 'POLICY_REVIEW',
            severity: f?.decision === 'deny' ? 'blocking' : f?.decision === 'review' ? 'warning' : 'info',
            action_id: backend.action_id,
            message: typeof f?.message === 'string' ? f.message : '',
          });
        }
        if (backendFindings.length === 0 && decision !== 'allow') {
          findings.push({
            code: typeof res.data?.reason_code === 'string' && res.data.reason_code !== '' ? res.data.reason_code : 'POLICY_REVIEW',
            severity: decision === 'deny' ? 'blocking' : 'warning',
            action_id: backend.action_id,
            message: typeof res.data?.detail === 'string' ? res.data.detail : '',
          });
        }
        evidenceActions.push({
          action_id: backend.action_id,
          action_type: backend.action_type,
          decision,
          reason_code: typeof res.data?.reason_code === 'string' ? res.data.reason_code : '',
          recipients_count: recipients.length,
          contains_injection: containsInjection,
          injection_detector: 'ts-policy-engine checkInjection (minimal patterns; server-side detection is authoritative follow-up)',
          schedule: { at, timezone, derived: notes.length === 0 || instant !== null && timezone !== null },
          is_holiday: isHoliday,
          is_friday_prayer: isFridayPrayer,
          ...(notes.length > 0 ? { notes } : {}),
        });
      }

      // Old summarize() semantics: blocking -> BLOCKED, warning/review ->
      // NEEDS_REVIEW, otherwise READY.
      const status = sawDeny ? 'BLOCKED' : sawReview || findings.some((f) => f.severity === 'warning') ? 'NEEDS_REVIEW' : 'READY';
      const plan: any = { ...inputPlan, actions: rawActions, findings, status };
      try {
        plan.plan_hash = computePlanHash(plan);
      } catch {
        delete plan.plan_hash;
      }
      return {
        ok: true,
        data: {
          plan,
          evidence: {
            persisted: false,
            evaluator: 'POST /api/v1/policies/evaluate',
            actions_evaluated: backendActions.length,
            per_action: evidenceActions,
          },
        },
      };
    }
    case 'get_plan': {
      const res = await apiGet(scope as Scope, token, `/office-agent/plans/${encodeURIComponent(String(args.plan_id ?? ''))}`);
      if (!res.ok) {
        // Preserve the legacy shape: an unknown id reads as { plan: null }.
        if (res.status === 404) return { ok: true, data: { plan: null } };
        return apiToolError(res);
      }
      return { ok: true, data: { plan: mapPlan(res.data) } };
    }
    case 'list_plans': {
      const bad = pageArgsError(args);
      if (bad) return bad;
      const status = typeof args?.status === 'string' ? args.status : null;
      const requesterId = typeof args?.requester_id === 'string' ? args.requester_id : null;
      const assigneeId = typeof args?.assignee_id === 'string' ? args.assignee_id : null;
      const page = readPageArgs(args, 100);
      // Contract status -> backend status; an already-backend value passes through.
      const backendStatus =
        status === null ? null : (CONTRACT_PLAN_STATUS_TO_BACKEND[status] ?? status);
      const fetched = await fetchAllItems(
        scope as Scope,
        token,
        '/office-agent/plans',
        { status: backendStatus, q: page.q },
        100,
      );
      if (!fetched.ok) return apiToolError(fetched);
      const mapped = fetched.result.items.map(mapPlan);
      /*
       * The backend serializer exposes no requester/assignee, so those two
       * legacy filters cannot match anything: they filter on absent fields
       * and honestly return an empty set rather than unfiltered rows.
       * Backend `q` already searched the stored JSON blobs server-side.
       */
      const filtered = mapped
        .filter((plan) => !requesterId || plan.requester_id === requesterId)
        .filter((plan) => !assigneeId || plan.assignee_id === assigneeId);
      return {
        ok: true,
        data: {
          plans: filtered.slice(page.offset, page.offset + page.limit),
          total: filtered.length,
          offset: page.offset,
          limit: page.limit,
          ...(fetched.result.truncated ? { truncated: true } : {}),
        },
      };
    }
    case 'request_approval_challenge': {
      /*
       * D-04: approval tokens used to be minted by the dashboard
       * (`apt_<timestamp>`), which meant the server could not tell an issued
       * token from any other string. The server now issues a one-time
       * challenge bound to (plan, plan_hash, approver), prints the six-digit
       * code to the server terminal, and stores only its hash.
       */
      const plan = await getPlan(args.plan_id);
      if (!plan) return { ok: false, error: { code: 'INVALID_PLAN', message: 'Plan not found.' } };
      if (plan.plan_hash !== args.plan_hash) {
        return { ok: false, error: { code: 'PLAN_HASH_MISMATCH', message: 'Plan hash mismatch.' } };
      }
      const principal = await resolvePrincipal(scope as Scope);
      if (!principal) {
        return {
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'No principal is bound to this token; an approval must be attributable.' },
        };
      }
      const created = await createApprovalChallenge({
        planId: plan.plan_id,
        planHash: plan.plan_hash,
        approverPrincipalId: principal.principal_id,
      });
      // Terminal-only disclosure: the dashboard must ask the human for this code.
      console.log(
        `[dextra] approval challenge ${created.challenge_id} for plan ${plan.plan_id}: ` +
          `${created.code} (expires ${created.expires_at})`,
      );
      const data: any = {
        challenge_id: created.challenge_id,
        expires_at: created.expires_at,
        plan_id: plan.plan_id,
        plan_hash: plan.plan_hash,
      };
      // In non-production mode the code is also returned to enable automated
      // tests and local development without scraping the server terminal.
      // Production keeps the code terminal-only (human confirmation).
      if (process.env.DEXTRA_ENV !== 'production') {
        data.approval_token = created.approval_token;
      }
      return { ok: true, data };
    }
    case 'submit_approval': {
      const plan = await getPlan(args.plan_id);
      if (!plan) return { ok: false, error: { code: 'INVALID_PLAN', message: 'Plan not found.' } };
      if (plan.plan_hash !== args.plan_hash) {
        return { ok: false, error: { code: 'PLAN_HASH_MISMATCH', message: 'Plan hash mismatch.' } };
      }
      const decision = args.decision;
      const principal = await resolvePrincipal(scope as Scope);
      /*
       * An approval is a human decision. Until now the fallback was
       * `args.approver_id`, which meant the audit trail recorded whatever the
       * client claimed. If the token binds no principal there is nobody to hold
       * responsible, so the approval is refused rather than attributed to a
       * string.
       */
      if (!principal) {
        return {
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'No principal is bound to this token; an approval must be attributable.' },
        };
      }
      const approverId = principal.principal_id;
      const consumed = await consumeApprovalChallenge({
        token: String(args.approval_token ?? ''),
        planId: plan.plan_id,
        planHash: plan.plan_hash,
        approverPrincipalId: approverId,
      });
      if (!consumed.ok) {
        return { ok: false, error: { code: consumed.code, message: consumed.message } };
      }
      const approval: Approval = {
        approval_id: `appr_${Date.now()}` as any,
        plan_id: plan.plan_id,
        plan_hash: plan.plan_hash,
        decision,
        approver_id: approverId,
        approval_token: args.approval_token,
        issued_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        status: decision === 'approve' ? 'granted' : decision === 'reject' ? 'rejected' : 'revision_requested',
      };
      await saveApproval(approval);

      if (decision === 'approve') {
        /* The mandate belongs to the plan's requester: it is authority to act on
           *their* request. `approver_id` is the server-resolved principal, not
           the client's claim — the previous version signed the client value into
           `issued_by` while recording the server value on the approval, so the
           two disagreed. */
        const mandate = issueMandate({
          plan,
          approval,
          approver_id: approverId,
          owner_principal_id: plan.requester_id,
          now: new Date().toISOString(),
        });
        await saveMandate(mandate);
        await appendAudit({
          event_id: nextEventId(),
          at: new Date().toISOString(),
          type: 'approval_granted',
          actor: 'dashboard',
          plan_id: plan.plan_id,
          mandate_id: mandate.mandate_id,
          plan_hash: plan.plan_hash,
          detail: { approver: approverId },
        } as any);
        return { ok: true, data: { approval_id: approval.approval_id, status: 'granted', mandate_id: mandate.mandate_id } };
      }
      if (decision === 'reject') {
        await appendAudit({
          event_id: nextEventId(),
          at: new Date().toISOString(),
          type: 'approval_rejected',
          actor: 'dashboard',
          plan_id: plan.plan_id,
          plan_hash: plan.plan_hash,
          detail: { approver: approverId },
        } as any);
        return { ok: true, data: { approval_id: approval.approval_id, status: 'rejected' } };
      }
      return { ok: true, data: { approval_id: approval.approval_id, status: 'revision_requested' } };
    }
    case 'get_mandate': {
      const res = await apiGet(scope as Scope, token, `/mandates/${encodeURIComponent(String(args.mandate_id ?? ''))}`);
      if (!res.ok) {
        if (res.status === 404) return { ok: true, data: { mandate: null } };
        return apiToolError(res);
      }
      return { ok: true, data: { mandate: mapMandate(res.data) } };
    }
    case 'list_mandates': {
      const bad = pageArgsError(args);
      if (bad) return bad;
      const status = typeof args?.status === 'string' ? args.status : null;
      const page = readPageArgs(args, 100);
      /*
       * `active` has no single backend status (issued/approved/executing all
       * map to it), so that filter is applied locally after fetching;
       * backend-native statuses pass through to the query.
       */
      const backendStatus =
        status === null || status === 'active' ? null : status;
      const fetched = await fetchAllItems(
        scope as Scope,
        token,
        '/mandates',
        {
          status: backendStatus,
          q: page.q,
          mandate_id: typeof args?.mandate_id === 'string' ? args.mandate_id : null,
          action_id: typeof args?.action_id === 'string' ? args.action_id : null,
        },
        200,
      );
      if (!fetched.ok) return apiToolError(fetched);
      const mapped = fetched.result.items.map(mapMandate);
      const filtered = (status ? mapped.filter((mandate) => mandate.status === status) : mapped);
      return {
        ok: true,
        data: {
          mandates: filtered.slice(page.offset, page.offset + page.limit),
          total: filtered.length,
          offset: page.offset,
          limit: page.limit,
          ...(fetched.result.truncated ? { truncated: true } : {}),
        },
      };
    }
    case 'issue_mandate': {
      const plan = await getPlan(args.plan_id);
      const approval = await getApproval(args.approval_id);
      if (!plan || !approval) return { ok: false, error: { code: 'INVALID_PLAN', message: 'Plan or approval not found.' } };
      const mandate = issueMandate({ plan, approval, approver_id: approval.approver_id, now: new Date().toISOString() });
      await saveMandate(mandate);
      /* Minting authority is a governance event. submit_approval records one on
       * the approve path; this second issuance path must be equally traceable,
       * otherwise a mandate could exist with no audit record of who asked for it. */
      await appendAudit({
        event_id: `evt_${Date.now()}`,
        at: new Date().toISOString(),
        type: 'mandate_issued',
        actor: 'dashboard',
        plan_id: plan.plan_id,
        mandate_id: mandate.mandate_id,
        plan_hash: plan.plan_hash,
        detail: { via: 'issue_mandate', approval_id: approval.approval_id, scope },
      } as any);
      return { ok: true, data: { mandate } };
    }
    case 'execute_action': {
      const mandate = await getMandate(args.mandate_id);
      if (!mandate) return { ok: false, error: { code: 'MANDATE_NOT_FOUND', message: 'Mandate not found.' } };

      const access = await mandateAccess(mandate, scope as Scope, 'execute');
      if (!access.ok) {
        /* A refused attempt is a fact about the system, so it is recorded. An
           access denial that leaves no trace is indistinguishable from an
           attempt that never happened. */
        await appendAudit({
          event_id: `evt_${Date.now()}`,
          at: new Date().toISOString(),
          type: 'mandate_rejected',
          actor: 'executor',
          plan_id: mandate.plan_id,
          mandate_id: mandate.mandate_id,
          detail: { reason: 'not_owner', principal: (await resolvePrincipal(scope as Scope))?.principal_id ?? 'unbound' },
        } as any);
        return access;
      }

      const result = await executeAction({ mandate_id: args.mandate_id, action_id: args.action_id, execution_key: args.execution_key, now: new Date().toISOString() });
      return { ok: true, data: { result } };
    }
    case 'revoke_mandate': {
      const mandate = await getMandate(args.mandate_id);
      if (!mandate) return { ok: false, error: { code: 'MANDATE_NOT_FOUND', message: 'Mandate not found.' } };

      const access = await mandateAccess(mandate, scope as Scope, 'revoke');
      if (!access.ok) {
        await appendAudit({
          event_id: `evt_${Date.now()}`,
          at: new Date().toISOString(),
          type: 'mandate_rejected',
          actor: 'dashboard',
          plan_id: mandate.plan_id,
          mandate_id: mandate.mandate_id,
          detail: { reason: 'not_owner_or_issuer', principal: (await resolvePrincipal(scope as Scope))?.principal_id ?? 'unbound' },
        } as any);
        return access;
      }

      const revoked = revokeMandate(mandate, new Date().toISOString());
      await saveMandate(revoked);
      await appendAudit({
        event_id: `evt_${Date.now()}`,
        at: new Date().toISOString(),
        type: 'mandate_revoked',
        actor: 'dashboard',
        mandate_id: mandate.mandate_id,
        detail: { by: access.principalId },
      } as any);
      return { ok: true, data: { mandate: revoked } };
    }
    case 'list_executions': {
      const bad = pageArgsError(args);
      if (bad) return bad;
      const mandateId = typeof args?.mandate_id === 'string' ? args.mandate_id : null;
      const actionId = typeof args?.action_id === 'string' ? args.action_id : null;
      const page = readPageArgs(args, 100);
      const fetched = await fetchAllItems(
        scope as Scope,
        token,
        '/executions',
        { q: page.q, mandate_id: mandateId, action_id: actionId },
        200,
      );
      if (!fetched.ok) return apiToolError(fetched);
      const filtered = fetched.result.items.map(mapExecution);
      /*
       * `summary` is computed over the whole filtered set, before `limit`.
       * Computing it over the page would make the totals depend on how many rows
       * the caller asked for — the classic dashboard bug where "success rate"
       * silently changes when you resize a table. When the fetch cap was hit
       * the set is flagged `truncated` instead of silently understated.
       */
      return {
        ok: true,
        data: {
          executions: filtered.slice(page.offset, page.offset + page.limit),
          total: filtered.length,
          offset: page.offset,
          limit: page.limit,
          summary: summarizeExecutions(filtered),
          ...(fetched.result.truncated ? { truncated: true } : {}),
        },
      };
    }
    case 'get_status': {
      // No by-id backend endpoint: the newest execution for (mandate, action)
      // is the status row, mirroring the store's getExecution ordering.
      const res = await apiGet(scope as Scope, token, '/executions', {
        mandate_id: typeof args?.mandate_id === 'string' ? args.mandate_id : null,
        action_id: typeof args?.action_id === 'string' ? args.action_id : null,
        limit: 1,
        offset: 0,
      });
      if (!res.ok) return apiToolError(res);
      const items: any[] = Array.isArray(res.data?.items) ? res.data.items : [];
      return { ok: true, data: { execution: items.length > 0 ? mapExecution(items[0]) : null } };
    }
    case 'get_audit_log': {
      const bad = pageArgsError(args);
      if (bad) return bad;
      const page = readPageArgs(args, 50);
      /*
       * Backend returns newest-first with no total and no checkpoint: fetch
       * the filtered set (capped, flagged when truncated), flip it back to
       * the chronological order clients already expect, and get the whole-
       * chain verdict from /audit-events/verify. The verdict covers the
       * WHOLE chain server-side: a chain that verifies only the returned
       * page says nothing about the events before it.
       */
      const fetched = await fetchAllItems(scope as Scope, token, '/audit-events', { q: page.q }, 500);
      if (!fetched.ok) return apiToolError(fetched);
      const all = fetched.result.items.map(mapAuditEvent).reverse();
      const verify = await apiGet(scope as Scope, token, '/audit-events/verify');
      const brokenSeq =
        verify.ok && typeof verify.data?.broken_at_seq === 'number' ? verify.data.broken_at_seq : null;
      const checked = verify.ok && typeof verify.data?.checked === 'number' ? verify.data.checked : 0;
      const integrity = verify.ok
        ? {
            verified: verify.data?.ok ? checked : brokenSeq !== null ? Math.max(0, brokenSeq - 1) : 0,
            unchained: 0,
            broken_at: brokenSeq !== null ? String(brokenSeq) : null,
            broken_index: brokenSeq !== null ? brokenSeq - 1 : null,
            malformed_at: null,
            checkpoint: null,
            checkpoint_status: 'missing',
            ok: verify.data?.ok === true,
            backend_verify: verify.data,
          }
        : {
            verified: 0,
            unchained: 0,
            broken_at: null,
            broken_index: null,
            malformed_at: null,
            checkpoint: null,
            checkpoint_status: 'missing',
            ok: false,
            backend_verify_available: false,
          };
      /*
       * Halaman dihitung dari ekor, karena log ini ditampilkan chronological
       * dengan offset berarti "lewati sekian event terakhir" — sama seperti
       * store lama. `limit: -1` tetap ditolak oleh pageArgsError.
       */
      const end = Math.max(0, all.length - page.offset);
      const start = Math.max(0, end - page.limit);
      return {
        ok: true,
        data: {
          events: all.slice(start, end),
          total: all.length,
          /* Berapa banyak event yang benar-benar dibaca. `total` adalah hasil
             filter di server; bila fetch terpotong di cap, `truncated`
             menandainya alih-alih diam-diam mengecilkan total. */
          scanned: fetched.result.items.length,
          offset: page.offset,
          limit: page.limit,
          integrity,
          ...(fetched.result.truncated ? { truncated: true } : {}),
        },
      };
    }
    case 'export_audit': {
      /*
       * Export writes a new artifact and never touches the log. The output
       * directory comes from the store's own layout, not from the caller, so a
       * caller cannot choose where the server writes.
       */
      const paths = getStorePaths();
      const principal = await resolvePrincipal(scope as Scope);
      try {
        const result = await exportAuditLog({
          sourcePath: paths.audit,
          checkpointPath: paths.auditCheckpoint,
          outDir: join(paths.dataDir, 'exports'),
          exportedBy: principal?.principal_id ?? `scope:${scope}`,
        });
        return {
          ok: true,
          data: {
            manifest: result.manifest,
            files: { jsonl: result.jsonlPath, manifest: result.manifestPath },
            /*
             * The command is part of the response because "verify it yourself"
             * is the point of the feature. The verifier needs neither this
             * server nor the dashboard nor the data directory.
             */
            verify_command: `node --experimental-strip-types packages/audit-export/src/cli.ts "${result.manifestPath}"`,
          },
        };
      } catch (error) {
        if (error instanceof AuditExportError) {
          return { ok: false, error: { code: error.code, message: error.message } };
        }
        throw error;
      }
    }
    case 'list_alerts': {
      /*
       * Read-only. There is deliberately no `send_alert` tool: dispatching is a
       * server-side consequence of something that already happened, not an
       * action a caller can request. A tool that sends arbitrary text to a chat
       * is a spam primitive with an audit trail attached.
       */
      const bad = pageArgsError(args);
      if (bad) return bad;
      /* Sama seperti daftar lain: batas halaman ditegakkan di sini, bukan
         diserahkan pada angka yang dikirim pemanggil. `limit: -1` sebelumnya
         mengembalikan seluruh berkas. */
      const page = readPageArgs(args, 50);
      const { deliveries, invalid } = await listAlertDeliveries();
      const filtered = deliveries.filter((d) => {
        if (typeof args?.kind === 'string' && d.alert.kind !== args.kind) return false;
        if (typeof args?.status === 'string' && d.status !== args.status) return false;
        return true;
      });
      /* Summary over the whole filtered set, before `limit`. Computing it from
         the page would make the counts change with page size, which reads as
         the system changing when only the query did. */
      const summary = summarizeAlertDeliveries(filtered);
      /* Halaman dihitung dari ekor dan urutannya dipertahankan seperti dulu:
         `offset: 0` mengembalikan `limit` pengiriman terakhir dalam urutan
         aslinya, sama seperti `slice(-limit)` sebelumnya. */
      const end = Math.max(0, filtered.length - page.offset);
      const start = Math.max(0, end - page.limit);
      return {
        ok: true,
        data: {
          alerts: filtered.slice(start, end),
          total: filtered.length,
          offset: page.offset,
          limit: page.limit,
          summary,
          invalid,
        },
      };
    }
    case 'list_specialists': {
      /* Read straight from workbuddy/agents/*.md. Nothing is added here: no
       * status, no version, no workload. Those were demo-data fields, and a
       * roster that reports them without a source is a roster that lies. */
      const specialists = await listSpecialists();
      return { ok: true, data: { specialists, total: specialists.length } };
    }
    default:
      return { ok: false, error: { code: 'INVALID_PLAN', message: `Unknown tool: ${name}` } };
  }
}
