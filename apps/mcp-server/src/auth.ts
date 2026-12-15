import { timingSafeEqual } from 'node:crypto';
import {
  SCOPE_CAPABILITIES,
  UNBACKED_CAPABILITIES,
  capabilitiesForScope,
  scopeAllowsTool,
  toolsForScope,
  type Capability,
  type Scope,
  type ToolName,
} from '../../../packages/contracts/src/authorization.ts';
import type { Principal } from '../../../packages/contracts/src/identity.ts';

export type { Scope };
export { toolsForScope };

export interface AuthContext {
  scope: Scope;
  token: string;
}

/**
 * Tokens are resolved on every call rather than captured at module load.
 *
 * Reading them once at import made rotation impossible without a restart, and
 * made the auth test misleading: assigning `process.env` inside a test body had
 * no effect on the already-captured constants, so the test passed only because
 * the defaults happened to match what it wrote.
 */
function readToken(name: 'DEXTRA_AGENT_TOKEN' | 'DEXTRA_OPS_TOKEN', fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

const DEV_AGENT='agent-dev-token', DEV_OPS='ops-dev-token';
function warnDevToken(name: string) {
  if (process.env.DEXTRA_ENV === 'production') {
    throw new Error(`${name} memakai nilai default dev di production mode — set ${name} eksplisit atau startup gagal`);
  }
  console.warn(`[dextra] WARNING: ${name} memakai default dev (${name==='DEXTRA_AGENT_TOKEN'?DEV_AGENT:DEV_OPS}). Wajib diganti di luar pengembangan lokal.`);
}
export function agentToken(): string {
  const v = readToken('DEXTRA_AGENT_TOKEN', DEV_AGENT);
  if (v === DEV_AGENT) warnDevToken('DEXTRA_AGENT_TOKEN');
  return v;
}

export function opsToken(): string {
  const v = readToken('DEXTRA_OPS_TOKEN', DEV_OPS);
  if (v === DEV_OPS) warnDevToken('DEXTRA_OPS_TOKEN');
  return v;
}

/**
 * Maps a bearer token to a scope. Returns null for anything unrecognised —
 * including an empty token, a token of the wrong length, and a token that
 * matches no configured principal. There is no fallback scope.
 */
export function resolveScope(token: string | undefined): Scope | null {
  if (token === undefined || token === '') return null;
  const tokBuf = Buffer.from(token);
  const candidates: Array<[Scope, string]> = [
    ['agent', agentToken()],
    ['ops', opsToken()],
  ];
  for (const [scope, expected] of candidates) {
    const expectedBuf = Buffer.from(expected);
    if (tokBuf.length === expectedBuf.length && timingSafeEqual(tokBuf, expectedBuf)) {
      return scope;
    }
  }
  return null;
}

/* Allowlists are derived from the capability contract, never hand-written.
 * See packages/contracts/src/authorization.ts for why. */
export const AGENT_TOOLS = new Set<string>(toolsForScope('agent'));
export const OPS_TOOLS = new Set<string>(toolsForScope('ops'));

export function isAllowed(scope: Scope, tool: string): boolean {
  return scopeAllowsTool(scope, tool);
}

/**
 * The caller's authorization context, as reported to the caller itself.
 *
 * This is what lets the dashboard stop guessing: instead of a hardcoded persona
 * deciding what the UI shows, the server states the scope it authenticated and
 * the capabilities that scope holds. The client renders that; it does not
 * invent it.
 */
export interface CallerContext {
  scope: Scope;
  /** Principal bound to this token server-side; null if none. */
  principal: Principal | null;
  capabilities: Capability[];
  /** Capabilities in the vocabulary that no scope grants — unimplemented, not denied. */
  unbacked_capabilities: Capability[];
  tools: ToolName[];
}

/**
 * Principal for a scope, without the retired JSON-store roster.
 *
 * Mapping: the env binding names the expected principal (`DEXTRA_OPS_PRINCIPAL`,
 * default `usr_nadia`; `DEXTRA_AGENT_PRINCIPAL`, default none), and the backend
 * session (`callerContext`) must report that same `principal_id`. The backend
 * principal is returned only on that match. An id that existed only in the old
 * roster file, an empty binding, or a backend that rejects the call all fail
 * closed to null — exactly as a missing roster entry did before — so callers
 * keep refusing instead of acting for an unverified identity.
 */
export async function resolvePrincipal(scope: Scope, token?: string): Promise<Principal | null> {
  const id = (
    scope === 'ops'
      ? (process.env.DEXTRA_OPS_PRINCIPAL ?? 'usr_nadia')
      : (process.env.DEXTRA_AGENT_PRINCIPAL ?? '')
  ).trim();
  if (id === '') return null;
  try {
    const ctx = await callerContext(scope, token);
    if (!ctx?.principal || ctx.principal.principal_id !== id) return null;
    return ctx.principal;
  } catch {
    return null;
  }
}

/**
 * Backend-backed caller context (MCP unification step 3): identity and
 * effective capabilities come from the FastAPI gateway (`GET /auth/session`
 * + `GET /permissions`) using the caller's forwarded bearer token, never
 * from the legacy JSON store. Returns null when the gateway rejects the
 * call — the handler surfaces that as an error instead of inventing a
 * principal. Tool list and unbacked capabilities stay contract-derived
 * locally because the backend has no MCP tool registry.
 */
export async function callerContext(scope: Scope, token?: string): Promise<CallerContext | null> {
  const { apiGet } = await import('./api-client.ts');
  const session = await apiGet(scope, token ?? '', '/auth/session');
  if (!session.ok) return null;
  const permissions = await apiGet(scope, token ?? '', '/permissions');
  const rawPrincipal: any =
    session.data?.principal ?? (permissions.ok ? (permissions as any).data?.principal : undefined);
  const principal: Principal | null =
    rawPrincipal && typeof rawPrincipal === 'object' && typeof rawPrincipal.principal_id === 'string'
      ? {
          principal_id: rawPrincipal.principal_id,
          display_name:
            typeof rawPrincipal.display_name === 'string' && rawPrincipal.display_name !== ''
              ? rawPrincipal.display_name
              : rawPrincipal.principal_id,
          org_id:
            typeof session.data?.tenant?.id === 'string'
              ? session.data.tenant.id
              : typeof rawPrincipal.tenant_id === 'string'
                ? rawPrincipal.tenant_id
                : '',
          role:
            typeof session.data?.role === 'string'
              ? session.data.role
              : typeof rawPrincipal.role === 'string'
                ? rawPrincipal.role
                : typeof rawPrincipal.kind === 'string'
                  ? rawPrincipal.kind
                  : '',
        }
      : null;
  const capabilities: Capability[] = Array.isArray(session.data?.capabilities)
    ? session.data.capabilities.filter((c: unknown) => typeof c === 'string')
    : capabilitiesForScope(scope);
  const unbacked: Capability[] =
    permissions.ok && Array.isArray((permissions as any).data?.unbacked_capabilities)
      ? (permissions as any).data.unbacked_capabilities.filter((c: unknown) => typeof c === 'string')
      : [...UNBACKED_CAPABILITIES];
  return {
    scope,
    principal,
    capabilities,
    unbacked_capabilities: unbacked,
    tools: toolsForScope(scope),
  };
}

/** Exported for documentation and tests; not used to make decisions. */
export const SCOPE_CAPABILITY_TABLE = SCOPE_CAPABILITIES;
