import { agentToken, opsToken, type Scope } from './auth.ts';

/**
 * FastAPI gateway client for read tools (MCP unification step 3).
 *
 * The bearer token is forwarded exactly as received from the MCP caller and
 * is never logged. When `handleTool` is invoked without a token (direct
 * internal/test calls), the configured scope token is used — `resolveScope`
 * only accepts a caller whose token equals that configured value, so the
 * fallback forwards the identical credential rather than a different one.
 */

export type ApiResult =
  | { ok: true; data: any; status: number }
  | { ok: false; status: number | null; code: string; message: string };

function apiBase(): string {
  const raw = process.env.DEXTRA_API_URL ?? 'http://127.0.0.1:8000';
  return raw.replace(/\/+$/, '');
}

export function bearerForScope(scope: Scope, provided?: string): string {
  if (provided !== undefined && provided !== '') return provided;
  return scope === 'ops' ? opsToken() : agentToken();
}

/** GET against the FastAPI gateway. Error bodies are never echoed back. */
export async function apiGet(
  scope: Scope,
  token: string,
  path: string,
  params: Record<string, string | number | null | undefined> = {},
): Promise<ApiResult> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
  }
  const qs = query.toString();
  const url = `${apiBase()}/api/v1${path}${qs === '' ? '' : `?${qs}`}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearerForScope(scope, token)}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, status: null, code: 'BACKEND_UNAVAILABLE', message: 'DEXTRA API gateway is unreachable.' };
  }
  if (res.status === 401) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'DEXTRA API gateway rejected the caller token.' };
  }
  if (res.status === 403) {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: 'DEXTRA API gateway denied this read for the caller scope.' };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: res.status === 404 ? 'NOT_FOUND' : 'BACKEND_ERROR',
      message: `DEXTRA API gateway returned HTTP ${res.status}.`,
    };
  }
  try {
    const data = await res.json();
    return { ok: true, data, status: res.status };
  } catch {
    return { ok: false, status: res.status, code: 'BACKEND_ERROR', message: 'DEXTRA API gateway returned a non-JSON response.' };
  }
}

export type ApiTextResult =
  | { ok: true; data: string; status: number }
  | { ok: false; status: number | null; code: string; message: string };

/**
 * GET raw text against the FastAPI gateway (audit JSONL export).
 * Mirrors apiGet: the bearer token is forwarded as received and never logged,
 * and the response body is returned to the caller only — never logged here.
 */
export async function apiGetText(
  scope: Scope,
  token: string,
  path: string,
  params: Record<string, string | number | null | undefined> = {},
): Promise<ApiTextResult> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
  }
  const qs = query.toString();
  const url = `${apiBase()}/api/v1${path}${qs === '' ? '' : `?${qs}`}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearerForScope(scope, token)}`,
        Accept: 'application/x-ndjson, text/plain',
      },
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return { ok: false, status: null, code: 'BACKEND_UNAVAILABLE', message: 'DEXTRA API gateway is unreachable.' };
  }
  if (res.status === 401) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'DEXTRA API gateway rejected the caller token.' };
  }
  if (res.status === 403) {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: 'DEXTRA API gateway denied this read for the caller scope.' };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: res.status === 404 ? 'NOT_FOUND' : 'BACKEND_ERROR',
      message: `DEXTRA API gateway returned HTTP ${res.status}.`,
    };
  }
  try {
    const data = await res.text();
    return { ok: true, data, status: res.status };
  } catch {
    return { ok: false, status: res.status, code: 'BACKEND_ERROR', message: 'DEXTRA API gateway returned an unreadable response.' };
  }
}

/**
 * POST against the FastAPI gateway (write tools, MCP unification step 4).
 * Mirrors apiGet: the bearer token is forwarded as received and never logged,
 * and error bodies are not echoed back — only a structured `detail.code`
 * from the backend is surfaced, never its free-text message.
 */
export async function apiPost(
  scope: Scope,
  token: string,
  path: string,
  body: unknown,
): Promise<ApiResult> {
  const url = `${apiBase()}/api/v1${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerForScope(scope, token)}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, status: null, code: 'BACKEND_UNAVAILABLE', message: 'DEXTRA API gateway is unreachable.' };
  }
  if (res.status === 401) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'DEXTRA API gateway rejected the caller token.' };
  }
  if (res.status === 403) {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: 'DEXTRA API gateway denied this write for the caller scope.' };
  }
  if (!res.ok) {
    let code = res.status === 404 ? 'NOT_FOUND' : 'BACKEND_ERROR';
    try {
      const parsed: any = await res.json();
      const detailCode = parsed?.detail?.code;
      if (typeof detailCode === 'string' && detailCode !== '') code = detailCode;
    } catch {
      /* non-JSON error body: keep the generic code above */
    }
    return {
      ok: false,
      status: res.status,
      code,
      message: `DEXTRA API gateway returned HTTP ${res.status}.`,
    };
  }
  try {
    const data = await res.json();
    return { ok: true, data, status: res.status };
  } catch {
    return { ok: false, status: res.status, code: 'BACKEND_ERROR', message: 'DEXTRA API gateway returned a non-JSON response.' };
  }
}

export interface FetchAllResult {
  items: any[];
  /** True when the safety cap was hit, so `items` is not the whole result set. */
  truncated: boolean;
}

/**
 * Page through a backend list endpoint whose per-request cap is lower than
 * the MCP page cap. Backend list responses carry no `total`, so the handlers
 * need the full filtered set to report an honest total (and, for executions,
 * a summary computed over more than the returned page). Fetching stops at
 * `maxRows`; `truncated` says the set may continue beyond what was fetched.
 */
export async function fetchAllItems(
  scope: Scope,
  token: string,
  path: string,
  params: Record<string, string | number | null | undefined>,
  pageSize: number,
  maxRows = 5000,
): Promise<{ ok: true; result: FetchAllResult } | { ok: false; status: number | null; code: string; message: string }> {
  const items: any[] = [];
  let offset = 0;
  for (;;) {
    const res = await apiGet(scope, token, path, { ...params, limit: pageSize, offset });
    if (!res.ok) return res;
    const page: any[] = Array.isArray(res.data?.items) ? res.data.items : [];
    items.push(...page);
    if (page.length < pageSize) return { ok: true, result: { items, truncated: false } };
    if (items.length >= maxRows) return { ok: true, result: { items: items.slice(0, maxRows), truncated: true } };
    offset += pageSize;
  }
}
