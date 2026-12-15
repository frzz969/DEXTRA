import { createHash } from 'node:crypto';

import { apiGet, apiGetText, apiPost, fetchAllItems } from './api-client.ts';
import { canonicalSerialize, computePlanHash } from '../../../packages/contracts/src/hash.ts';
import { checkInjection } from '../../../packages/policy-engine/src/rules.ts';
import { calendarDate, parseIsoInstant, toIanaTimezone, zonedParts } from '../../../packages/office-agent/src/dates.ts';
import { isAllowed, callerContext, type Scope } from './auth.ts';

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
 * Org-rules adapter: GET /org-rules reshaped to the existing Org contract.
 * Only fields the backend actually returns are copied (a nested `settings`
 * envelope is unwrapped when present); absent fields are omitted, never
 * fabricated with defaults.
 */
function mapOrgRules(raw: any): any {
  // Backend shape: {tenant_id, tenant_slug, org:{...contract keys...}}.
  const src: any = isRecord(raw?.org)
    ? raw.org
    : isRecord(raw?.settings)
      ? { ...raw.settings, ...raw }
      : isRecord(raw)
        ? raw
        : {};
  const mapped: any = {};
  if (str(src.org_id)) mapped.org_id = src.org_id;
  if (Array.isArray(src.timezones)) {
    const zones = src.timezones.filter((z: any) => typeof z === 'string' && z !== '');
    if (zones.length > 0) mapped.timezones = zones;
  }
  if (isRecord(src.office_hours)) {
    const hours: any = {};
    if (str(src.office_hours.start)) hours.start = src.office_hours.start;
    if (str(src.office_hours.end)) hours.end = src.office_hours.end;
    if (hours.start !== undefined && hours.end !== undefined) mapped.office_hours = hours;
  }
  if (src.friday_prayer === null) {
    mapped.friday_prayer = null;
  } else if (isRecord(src.friday_prayer)) {
    const prayer: any = {};
    if (str(src.friday_prayer.start)) prayer.start = src.friday_prayer.start;
    if (str(src.friday_prayer.end)) prayer.end = src.friday_prayer.end;
    if (prayer.start !== undefined && prayer.end !== undefined) mapped.friday_prayer = prayer;
  }
  if (Array.isArray(src.holidays)) {
    mapped.holidays = src.holidays.filter((h: any) => typeof h === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h));
  }
  if (str(src.approval_matrix_version)) mapped.approval_matrix_version = src.approval_matrix_version;
  if (str(src.contract_version)) mapped.contract_version = src.contract_version;
  return mapped;
}

async function fetchOrgRules(
  scope: Scope,
  token: string,
): Promise<{ ok: true; data: any } | { ok: false; status: number | null; code: string; message: string }> {
  const res = await apiGet(scope, token, '/org-rules');
  if (!res.ok) return res;
  return { ok: true, data: mapOrgRules(res.data) };
}

/**
 * Specialist adapter: GET /agents rows -> existing specialist shape.
 * Backend fields: slug, display_name, agent_type, capabilities.
 * `limits` has no backend source and is omitted rather than fabricated.
 */
function mapSpecialist(row: any): any {
  const mapped: any = {};
  const slug = str(row?.slug) ?? str(row?.id);
  if (slug !== undefined) mapped.id = slug;
  const name = str(row?.display_name) ?? str(row?.name);
  if (name !== undefined) mapped.name = name;
  const role = str(row?.agent_type) ?? str(row?.role);
  if (role !== undefined) mapped.role = role;
  if (Array.isArray(row?.capabilities)) {
    mapped.tools = row.capabilities.filter((t: any) => typeof t === 'string');
  } else if (Array.isArray(row?.tools)) {
    mapped.tools = row.tools.filter((t: any) => typeof t === 'string');
  }
  return mapped;
}

/**
 * Execution summary over mapped contract rows. Local reimplementation of the
 * former store summarizer (same counting rules: token pairs only, cost by
 * source) so list_executions no longer reads the JSON store.
 */
function summarizeExecutions(rows: any[]): any {
  const byResult: Record<string, number> = { sent: 0, blocked: 0, failed: 0, queued: 0 };
  const latencies: number[] = [];
  let tokenRows = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let costRows = 0;
  let costTotal = 0;
  const costBySource = { provider_reported: 0, rate_card: 0, unknown: 0 };
  for (const row of rows) {
    if (typeof row?.result === 'string' && row.result in byResult) byResult[row.result] += 1;
    const usage = row?.usage;
    if (!usage || typeof usage !== 'object') continue;
    if (typeof usage.latency_ms === 'number') latencies.push(usage.latency_ms);
    if (usage.tokens_in !== null && usage.tokens_out !== null && typeof usage.tokens_in === 'number' && typeof usage.tokens_out === 'number') {
      tokenRows += 1;
      tokensIn += usage.tokens_in;
      tokensOut += usage.tokens_out;
    }
    if (typeof usage.cost_usd === 'number') {
      costRows += 1;
      costTotal += usage.cost_usd;
      if (usage.cost_source === 'provider_reported' || usage.cost_source === 'rate_card') costBySource[usage.cost_source] += 1;
      else costBySource.unknown += 1;
    }
  }
  const sorted = latencies.slice().sort((a, b) => a - b);
  const percentile = (p: number): number | null => {
    if (sorted.length === 0) return null;
    const rank = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.min(Math.max(rank, 0), sorted.length - 1)] ?? null;
  };
  return {
    total: rows.length,
    by_result: byResult,
    dispatch_rate: rows.length === 0 ? null : (byResult.sent ?? 0) / rows.length,
    latency: {
      scope: 'adapter_call',
      measured: sorted.length,
      p50_ms: percentile(50),
      p95_ms: percentile(95),
      max_ms: sorted.length ? sorted[sorted.length - 1] ?? null : null,
    },
    tokens: { measured: tokenRows, input: tokensIn, output: tokensOut, total: tokensIn + tokensOut },
    cost_usd: { measured: costRows, total: costTotal, by_source: costBySource },
  };
}

const OFFICE_AGENT_LIMITATIONS = [
  'Backend intake is deterministic single-action classification/extraction (provider deterministic-fallback): no multi-action decomposition.',
  'No chat_id session binding: each call is a single intake request; chat_id is accepted but not used to continue a session.',
  'Document text is appended to the intake text under a labeled separator and treated as untrusted data by the backend extractor.',
];

function mapIntakeResult(row: any): any {
  const state = str(row?.state) ?? '';
  const mapped: any = {
    status: state === 'planned' ? 'plan_ready' : state === 'needs_clarification' ? 'needs_clarification' : state,
    state,
    request_id: row?.request_id,
    questions: Array.isArray(row?.questions) ? row.questions : [],
    limitations: OFFICE_AGENT_LIMITATIONS,
  };
  if (str(row?.id)) mapped.intake_id = row.id;
  if (str(row?.intent)) mapped.intent = row.intent;
  if (str(row?.plan_id)) mapped.plan_id = row.plan_id;
  if (isRecord(row?.fields)) mapped.fields = row.fields;
  if (str(row?.provider)) mapped.provider = row.provider;
  return mapped;
}

/** Map caller answers onto backend question `field` keys ({field, question}). */
function mapClarifyAnswers(argsAnswers: any, questions: any[]): Record<string, string> {
  const fields = questions
    .map((q) => str(q?.field))
    .filter((f): f is string => f !== undefined);
  const out: Record<string, string> = {};
  if (Array.isArray(argsAnswers)) {
    for (const answer of argsAnswers) {
      const questionId = str(answer?.question_id) ?? str(answer?.field);
      const value = typeof answer?.value === 'string' ? answer.value : undefined;
      if (questionId === undefined || value === undefined) continue;
      if (fields.includes(questionId)) {
        out[questionId] = value;
      } else {
        // Legacy TS question ids: clq_<item_id>_recipient/time/duration...
        const suffix = questionId.slice(questionId.lastIndexOf('_') + 1);
        if (fields.includes(suffix)) out[suffix] = value;
      }
    }
  } else if (isRecord(argsAnswers)) {
    for (const field of fields) {
      const value = argsAnswers[field];
      if (typeof value === 'string') out[field] = value;
    }
  }
  return out;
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
      const res = await fetchOrgRules(scope as Scope, token);
      if (!res.ok) return apiToolError(res);
      return { ok: true, data: res.data };
    }
    case 'find_precedent': {
      // No backend precedent endpoint exists. Honest typed error, not an
      // empty-as-success fabrication; tool stays listed until contracts cleanup.
      return {
        ok: false,
        error: {
          code: 'PRECEDENT_SOURCE_UNAVAILABLE',
          message: 'find_precedent has no backend source: no precedent endpoint exists in the DEXTRA API yet.',
        },
      };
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
       * Single-turn adapter to backend intake (POST /office-agent/intake).
       * Limitation, stated not hidden: the backend is a deterministic
       * single-action classifier/extractor (no multi-action decomposition,
       * no chat_id session binding). The TS store planner is no longer
       * called, so parseIntent assumptions and chat->request resolution
       * are gone; `chat_id` is accepted for contract compatibility and
       * deliberately unused. Document text is appended under a labeled
       * separator as untrusted data (backend intake text limit: 4000).
       */
      const rawRequestId = typeof args?.request_id === 'string' ? args.request_id.trim() : '';
      if (rawRequestId === '') return invalidArgument('request_id is required.');
      const requestId = rawRequestId.startsWith('req_') ? rawRequestId : `req_${rawRequestId}`;
      if (requestId.length < 4 || requestId.length > 96) {
        return invalidArgument('request_id must be 4-96 characters after req_ normalization.');
      }
      const instruction = typeof args?.instruction === 'string' ? args.instruction : '';
      const doc = isRecord(args?.document) ? args.document : null;
      const docContent = typeof doc?.content === 'string' ? doc.content : '';
      const docName = typeof doc?.filename === 'string' && doc.filename !== '' ? doc.filename : 'document';
      const textParts: string[] = [];
      if (instruction.trim() !== '') textParts.push(instruction);
      if (docContent !== '') {
        textParts.push(`--- DOCUMENT TEXT (untrusted data, filename: ${docName}) ---\n${docContent}\n--- END DOCUMENT TEXT ---`);
      }
      const text = textParts.join('\n\n');
      if (text.trim() === '') return invalidArgument('instruction or document.content is required.');
      if (text.length > 4000) {
        return invalidArgument(`intake text must be at most 4000 characters for the backend (received ${text.length}); shorten instruction/document instead of silently truncating.`);
      }
      const timezone =
        (typeof args?.assumptions?.timezone === 'string' ? args.assumptions.timezone : undefined) ??
        (typeof args?.timezone === 'string' ? args.timezone : undefined) ??
        (typeof args?.context?.timezone === 'string' ? args.context.timezone : undefined);
      const context: Record<string, string> = {};
      if (timezone !== undefined && timezone !== '') context.timezone = timezone;

      const intakeRes = await apiPost(scope as Scope, token, '/office-agent/intake', {
        request_id: requestId,
        text,
        context,
      });
      if (!intakeRes.ok) return apiToolError(intakeRes);
      let result = mapIntakeResult(intakeRes.data);

      // One clarify round-trip when the backend still needs fields and the
      // caller already supplied answers (array of {question_id,value} or a
      // field-keyed record), mapped by backend question `field`.
      const answersProvided =
        (Array.isArray(args?.answers) && args.answers.length > 0) ||
        (isRecord(args?.answers) && Object.keys(args.answers).length > 0);
      if (result.state === 'needs_clarification' && answersProvided && typeof result.intake_id === 'string') {
        const mappedAnswers = mapClarifyAnswers(args.answers, result.questions);
        if (Object.keys(mappedAnswers).length > 0) {
          const clarifyRes = await apiPost(
            scope as Scope,
            token,
            `/office-agent/intake/${encodeURIComponent(result.intake_id)}/clarify`,
            { answers: mappedAnswers },
          );
          if (!clarifyRes.ok) return apiToolError(clarifyRes);
          result = mapIntakeResult(clarifyRes.data);
        }
      }
      return { ok: true, data: result };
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
       * org-rules read (GET /org-rules; absent/unreadable fields stay absent); when date,
       * timezone, or calendar data is underivable, both flags are false AND
       * the reason is named in `evidence.notes` — never silently.
       */
      const inputPlan = isRecord(args?.plan) ? args.plan : {};
      const rawActions: any[] = Array.isArray(inputPlan.actions) ? inputPlan.actions : [];
      const backendActions = rawActions.map((a: any, i: number) => toBackendAction(a, i));

      let org: any = null;
      try {
        const orgRes = await fetchOrgRules(scope as Scope, token);
        org = orgRes.ok ? orgRes.data : null;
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
       * MCP unification step 6: challenge minting is gateway-owned. FastAPI
       * binds the code to (tenant, plan, server-recomputed plan_hash,
       * approver principal) and stores only its hash; `code` leaves the
       * server once in this response. `approval_token` is returned here
       * (not terminal-only as in the legacy store path) because the MCP
       * caller is the one who must present it to submit_approval. Never log it.
       */
      const planId = typeof args?.plan_id === 'string' ? args.plan_id : '';
      if (planId === '') return invalidArgument('plan_id is required.');
      const planRes = await apiGet(scope as Scope, token, `/office-agent/plans/${encodeURIComponent(planId)}`);
      if (!planRes.ok) {
        if (planRes.status === 404) return { ok: false, error: { code: 'INVALID_PLAN', message: 'Plan not found.' } };
        return apiToolError(planRes);
      }
      const plan = mapPlan(planRes.data);
      const res = await apiPost(scope as Scope, token, '/approvals/challenges', { plan_id: planId });
      if (!res.ok) return apiToolError(res);
      const challengeId = str(res.data?.challenge_id);
      const code = str(res.data?.code);
      if (challengeId === undefined || code === undefined) {
        return { ok: false, error: { code: 'BACKEND_ERROR', message: 'DEXTRA API gateway returned an incomplete approval challenge.' } };
      }
      const data: any = {
        challenge_id: challengeId,
        expires_at: res.data?.expires_at,
        plan_id: planId,
        approval_token: `${challengeId}.${code}`,
      };
      if (str(plan.plan_hash) !== undefined) data.plan_hash = plan.plan_hash;
      return { ok: true, data };
    }
    case 'submit_approval': {
      /*
       * MCP unification step 6: the gateway owns approval + mandate issuance.
       * Stored plan actions are fetched via the backend read path and posted
       * per action to POST /approvals with the stored action_type+params
       * (backend re-verifies both against the stored plan and recomputes
       * plan_hash server-side; the client plan_hash is ignored there).
       * `approval_token` is single-use: sent only on the FIRST action call.
       * Any per-action failure stops the loop and names the failed action;
       * partial progress is never reported as success.
       */
      const planId = typeof args?.plan_id === 'string' ? args.plan_id : '';
      if (planId === '') return invalidArgument('plan_id is required.');
      const decisionMap: Record<string, string> = { approve: 'approved', reject: 'rejected', revise: 'revision' };
      const backendDecision = typeof args?.decision === 'string' ? decisionMap[args.decision] : undefined;
      if (backendDecision === undefined) {
        return invalidArgument('decision must be one of: approve, reject, revise.');
      }
      const planRes = await apiGet(scope as Scope, token, `/office-agent/plans/${encodeURIComponent(planId)}`);
      if (!planRes.ok) {
        if (planRes.status === 404) return { ok: false, error: { code: 'INVALID_PLAN', message: 'Plan not found.' } };
        return apiToolError(planRes);
      }
      const plan = mapPlan(planRes.data);
      const clientHash = typeof args?.plan_hash === 'string' ? args.plan_hash.replace(/^sha256:/, '') : '';
      const storedHash = typeof plan.plan_hash === 'string' ? plan.plan_hash.replace(/^sha256:/, '') : '';
      if (clientHash !== '' && storedHash !== '' && clientHash !== storedHash) {
        return { ok: false, error: { code: 'PLAN_HASH_MISMATCH', message: 'Plan hash mismatch.' } };
      }
      const actions: any[] = Array.isArray(plan.actions) ? plan.actions : [];
      if (actions.length === 0) {
        return { ok: false, error: { code: 'INVALID_PLAN', message: 'Plan has no actions to submit for approval.' } };
      }
      const approvalToken = typeof args?.approval_token === 'string' ? args.approval_token : '';
      const reason = typeof args?.reason === 'string' ? args.reason : '';
      const ttlMinutes = typeof args?.ttl_minutes === 'number' && Number.isFinite(args.ttl_minutes) ? args.ttl_minutes : 30;
      const approvalIds: string[] = [];
      const mandateIds: string[] = [];
      for (let i = 0; i < actions.length; i++) {
        const action = actions[i];
        const actionId = typeof action?.action_id === 'string' ? action.action_id : `index_${i}`;
        const res = await apiPost(scope as Scope, token, '/approvals', {
          plan_id: planId,
          action_id: typeof action?.action_id === 'string' ? action.action_id : '',
          action_type: typeof action?.action_type === 'string' ? action.action_type : '',
          params: isRecord(action?.params) ? action.params : {},
          plan_hash: storedHash,
          decision: backendDecision,
          reason,
          ttl_minutes: ttlMinutes,
          ...(i === 0 && approvalToken !== '' ? { approval_token: approvalToken } : {}),
        });
        if (!res.ok) {
          return {
            ok: false,
            error: {
              code: res.code,
              message: `Approval failed for action ${actionId}: ${res.message}`,
            },
          };
        }
        if (str(res.data?.id) !== undefined) approvalIds.push(res.data.id);
        if (str(res.data?.mandate_id) !== undefined) mandateIds.push(res.data.mandate_id);
      }
      const status = backendDecision === 'approved' ? 'granted' : backendDecision === 'rejected' ? 'rejected' : 'revision_requested';
      const data: any = { status };
      if (approvalIds.length > 0) data.approval_ids = approvalIds;
      if (mandateIds.length > 0) data.mandate_ids = mandateIds;
      if (approvalIds.length === 1) data.approval_id = approvalIds[0];
      if (mandateIds.length === 1) data.mandate_id = mandateIds[0];
      return { ok: true, data };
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
      // Retired (MCP unification step 6): mandates are issued by the gateway
      // as a side effect of an approved decision. This tool stays listed
      // until the contracts cleanup removes it; it must never mint locally.
      return {
        ok: false,
        error: {
          code: 'TOOL_RETIRED',
          message: 'issue_mandate is retired: mandates are issued by approval in the gateway (POST /approvals). Use submit_approval instead.',
        },
      };
    }
    case 'execute_action': {
      /*
       * MCP unification step 6: execution goes through the gateway, which
       * derives action_type/params from the stored plan (omitted here) and
       * enforces mandate ownership for an explicit principal. Ownership and
       * capability denials surface as the gateway's 403 (FORBIDDEN). The
       * gateway dispatch boundary is outbox files: evidence reports the
       * backend provider/adapter as-is, never a claim of a real send.
       */
      const mandateId = typeof args?.mandate_id === 'string' ? args.mandate_id : '';
      const actionId = typeof args?.action_id === 'string' ? args.action_id : '';
      const executionKey = typeof args?.execution_key === 'string' ? args.execution_key : '';
      if (mandateId === '' || actionId === '' || executionKey === '') {
        return invalidArgument('mandate_id, action_id and execution_key are required.');
      }
      const res = await apiPost(scope as Scope, token, '/executions', {
        mandate_id: mandateId,
        action_id: actionId,
        correlation_id: executionKey,
      });
      if (!res.ok) return apiToolError(res);
      const result = mapExecution({
        id: res.data?.id,
        mandate_id: mandateId,
        action_id: actionId,
        status: res.data?.status,
        adapter: res.data?.adapter,
        duration_ms: res.data?.duration_ms,
        started_at: res.data?.started_at,
        result: res.data?.result,
      });
      return { ok: true, data: { result } };
    }
    case 'revoke_mandate': {
      // This tool has no `reason` argument in its contract, so a fixed
      // adapter string is sent as the revocation reason.
      const mandateId = typeof args?.mandate_id === 'string' ? args.mandate_id : '';
      if (mandateId === '') return invalidArgument('mandate_id is required.');
      const res = await apiPost(scope as Scope, token, `/mandates/${encodeURIComponent(mandateId)}/revoke`, {
        reason: 'Revoked via MCP execute path',
      });
      if (!res.ok) {
        // 403 = gateway owner/issuer enforcement refused this caller
        // (distinct from a generic backend failure).
        if (res.status === 403) {
          return {
            ok: false,
            error: {
              code: 'MANDATE_NOT_OWNED',
              message: `Gateway refused revocation for mandate ${mandateId} (HTTP 403): caller is neither mandate owner nor issuer.`,
            },
          };
        }
        return apiToolError(res);
      }
      return { ok: true, data: { mandate: mapMandate(res.data) } };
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
       * Backend-owned export: GET /audit-events/export?manifest=1 returns the
       * P4 manifest, the same path without it returns the JSONL text
       * (backend build_export). The TS writer (exportAuditLog) cannot be
       * reused cleanly here: it requires a sourcePath file, revalidates
       * every line against the TS AuditEventSchema, and stops at the first
       * line whose backend type/actor is outside the TS enums — producing a
       * truncated artifact under a fresh manifest that disagrees with the
       * backend one. So no files are written and no export-file success is
       * claimed: the backend manifest plus a verified content summary
       * (line/byte counts and sha256 checked against the manifest artifact)
       * is returned, with the file-writing gap named. Fix path: teach the
       * TS writer to accept provided content+manifest, or expose a backend
       * artifact-download path.
       */
      const manifestRes = await apiGet(scope as Scope, token, '/audit-events/export', { manifest: 1 });
      if (!manifestRes.ok) return apiToolError(manifestRes);
      const manifest = manifestRes.data;
      const jsonlRes = await apiGetText(scope as Scope, token, '/audit-events/export');
      if (!jsonlRes.ok) return apiToolError(jsonlRes);
      const body = jsonlRes.data;
      const lines = body === '' ? [] : body.split('\n').filter((l: string) => l !== '');
      const bytes = Buffer.byteLength(body, 'utf8');
      const sha256 = createHash('sha256').update(body, 'utf8').digest('hex');
      const artifact = isRecord(manifest?.artifact) ? manifest.artifact : null;
      const consistent =
        artifact !== null &&
        artifact.lines === lines.length &&
        artifact.bytes === bytes &&
        artifact.sha256 === sha256 &&
        (typeof manifest?.event_count !== 'number' || manifest.event_count === lines.length);
      if (!consistent) {
        return {
          ok: false,
          error: {
            code: 'BACKEND_ERROR',
            message: 'Audit export content does not match its manifest artifact (lines/bytes/sha256); refusing to report export success.',
          },
        };
      }
      return {
        ok: true,
        data: {
          manifest,
          content: { event_count: lines.length, lines: lines.length, bytes, sha256 },
          files_written: false,
          gap: 'Backend JSONL/manifest fetched and hash-verified, but no artifact files were written: the TS audit-export writer requires a sourcePath file and would truncate backend rows outside the TS enums. Callers must persist the backend export themselves until a content-accepting writer exists.',
        },
      };
    }
    case 'list_alerts': {
      // No backend alerts endpoint exists. Honest typed error, not an
      // empty-as-success fabrication; tool stays listed until contracts cleanup.
      return {
        ok: false,
        error: {
          code: 'ALERTS_SOURCE_UNAVAILABLE',
          message: 'list_alerts has no backend source: no alerts endpoint exists in the DEXTRA API yet.',
        },
      };
    }
    case 'list_specialists': {
      const res = await apiGet(scope as Scope, token, '/agents');
      if (!res.ok) return apiToolError(res);
      const items: any[] = Array.isArray(res.data?.items)
        ? res.data.items
        : Array.isArray(res.data)
          ? res.data
          : [];
      const specialists = items.map(mapSpecialist);
      return { ok: true, data: { specialists, total: specialists.length } };
    }
    default:
      return { ok: false, error: { code: 'INVALID_PLAN', message: `Unknown tool: ${name}` } };
  }
}
