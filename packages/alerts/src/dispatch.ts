import { createHash, randomUUID } from 'node:crypto';

import {
  AlertAttemptSchema,
  type Alert,
  type AlertAttempt,
  type AlertAttemptStatus,
  type AlertDelivery,
  type AuditEvent,
  type DispatchOutcomeStatus,
} from '../../contracts/src/index.ts';

import { MAX_ATTEMPTS, classifyStatus, nextDelayMs } from './policy.ts';
import type { AlertTransport } from './transport.ts';

/**
 * Delivery persistence: the backend now has an `alert_deliveries` table
 * (migration r8a1b2c3d4e5, POST/GET /alerts/deliveries). Dispatch records
 * each outcome there best-effort (see recordDelivery below) and checks it
 * before sending for cross-scan duplicate suppression within
 * DELIVERY_DEDUPE_WINDOW_MS. Recording is strictly best-effort: any
 * failure (no token env, backend unreachable, non-2xx) is swallowed and
 * the structured stderr line remains the fallback record — dispatch
 * behaviour never depends on the backend being reachable. When no token
 * env is configured, recording/dedupe are silent no-ops.
 */
export const DISPATCH_STALE_MS = 5 * 60 * 1000;

/** Cross-scan dedupe window: a `sent` delivery for the same alert_hash
 *  younger than this suppresses the send (recorded as `suppressed`). */
export const DELIVERY_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface DispatchDeps {
  transport: AlertTransport;
  /** Target chat. Required even for the fake transport, so the shape is honest. */
  chatId: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  jitter?: () => number;
  /** Injected in tests to capture audit events. Default: structured stderr line. */
  audit?: (event: AuditEvent) => Promise<void>;
  /** Backend base for best-effort delivery recording; default DEXTRA_API_URL. */
  apiBase?: string;
  /** Test seam for the delivery-record fetch; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

export interface DispatchOutcome {
  status: DispatchOutcomeStatus;
  /** In-memory only; see the persistence-gap note above. Not persisted. */
  delivery: AlertDelivery;
  /** Number of send attempts actually made by this call. */
  attempts: number;
}

/** Plain-text message. No markup: Telegram would reject unescaped user text. */
export function renderAlertText(alert: Alert): string {
  const lines = [`[DEXTRA] ${alert.severity.toUpperCase()} · ${alert.kind}`];
  for (const [key, value] of Object.entries(alert.payload)) {
    lines.push(`${key}: ${value}`);
  }
  const subject = Object.entries(alert.subject)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value}`);
  if (subject.length > 0) {
    lines.push(subject.join(' '));
  }
  lines.push(`alert_id: ${alert.alert_id}`);
  return lines.join('\n');
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function alertHash(alertId: string): string {
  return createHash('sha256').update(alertId).digest('hex').slice(0, 16);
}

function logDecision(record: Record<string, string | number>): void {
  process.stderr.write(`${JSON.stringify({ event: 'alert_delivery_decision', ...record })}\n`);
}

/**
 * Best-effort delivery persistence against POST/GET /alerts/deliveries.
 * Token/base resolution mirrors scan.ts (DEXTRA_OPS_TOKEN preferred —
 * it holds `ingest_audit`; agent-token fallback; DEXTRA_API_URL or the
 * scan default base). Duplicated here, not imported from scan.ts, because
 * scan.ts imports this module (importing back would be a cycle). Unlike
 * scan's fail-closed reads, every helper here swallows errors: recording
 * must never break dispatch, and the stderr lines remain the fallback.
 */
function deliveryToken(): string | undefined {
  const token = process.env.DEXTRA_OPS_TOKEN ?? process.env.DEXTRA_AGENT_TOKEN;
  return token === undefined || token === '' ? undefined : token;
}

function deliveryBase(apiBase?: string): string {
  return (apiBase ?? process.env.DEXTRA_API_URL ?? 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

/** Pure dedupe predicate: any `sent` item delivered within the window. */
export function hasRecentSentDelivery(
  items: readonly { status?: unknown; delivered_at?: unknown }[],
  nowMs: number,
  windowMs: number = DELIVERY_DEDUPE_WINDOW_MS,
): boolean {
  return items.some((item) => {
    if (item.status !== 'sent' || typeof item.delivered_at !== 'string') return false;
    const at = Date.parse(item.delivered_at);
    return Number.isFinite(at) && nowMs - at >= 0 && nowMs - at < windowMs;
  });
}

async function fetchRecentSent(
  deps: DispatchDeps,
  hash: string,
  nowMs: number,
): Promise<boolean> {
  const token = deliveryToken();
  if (token === undefined) return false;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const url = `${deliveryBase(deps.apiBase)}/api/v1/alerts/deliveries?alert_hash=${encodeURIComponent(hash)}&limit=20`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return false;
  const data: unknown = await res.json();
  if (typeof data !== 'object' || data === null || !('items' in data)) return false;
  const items = (data as { items?: unknown }).items;
  if (!Array.isArray(items)) return false;
  return hasRecentSentDelivery(
    items.filter((i): i is { status?: unknown; delivered_at?: unknown } =>
      typeof i === 'object' && i !== null),
    nowMs,
  );
}

async function recordDelivery(
  deps: DispatchDeps,
  body: {
    alert_hash: string;
    kind: string;
    provider: string;
    status: 'sent' | 'failed' | 'suppressed';
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  const token = deliveryToken();
  if (token === undefined) return;
  const fetchImpl = deps.fetchImpl ?? fetch;
  await fetchImpl(`${deliveryBase(deps.apiBase)}/api/v1/alerts/deliveries`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

/** Fire-and-forget wrapper: recording failure must never break dispatch. */
async function recordDeliveryBestEffort(
  deps: DispatchDeps,
  body: Parameters<typeof recordDelivery>[1],
): Promise<void> {
  try {
    await recordDelivery(deps, body);
  } catch {
    /* stderr decision lines already emitted remain the fallback record. */
  }
}

function defaultAudit(event: AuditEvent): Promise<void> {
  process.stderr.write(
    `${JSON.stringify({
      event: 'alert_audit',
      type: event.type,
      alert_hash: typeof event.detail.alert_id === 'string' ? alertHash(event.detail.alert_id) : undefined,
      kind: event.detail.kind,
      severity: event.detail.severity,
      attempt: event.detail.attempt,
      provider: event.detail.provider,
      status: event.detail.status,
      ...(event.detail.provider_status !== undefined ? { provider_status: event.detail.provider_status } : {}),
      ...(event.detail.error !== undefined ? { error: event.detail.error } : {}),
      at: event.at,
    })}\n`,
  );
  return Promise.resolve();
}

/**
 * Sends one alert, retrying per policy, and emits one audit record per
 * attempt (injected sink, or a structured stderr line by default).
 * The final outcome is recorded best-effort via /alerts/deliveries (see
 * the persistence note above); transport/retry/render logic is unchanged.
 */
export async function dispatchAlert(alert: Alert, deps: DispatchDeps): Promise<DispatchOutcome> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? defaultSleep;
  const jitter = deps.jitter ?? Math.random;
  const audit = deps.audit ?? defaultAudit;

  const startedAt = now();
  const hash = alertHash(alert.alert_id);
  let delivery: AlertDelivery = {
    alert,
    status: 'dispatching',
    provider: deps.transport.name,
    attempts: [],
    suppressed_count: 0,
    first_at: startedAt.toISOString(),
    last_at: startedAt.toISOString(),
  };
  logDecision({
    decision: 'dispatch',
    alert_hash: alertHash(alert.alert_id),
    kind: alert.kind,
    provider: deps.transport.name,
    at: startedAt.toISOString(),
  });

  /* Cross-scan dedupe (best-effort): a sent delivery for this hash inside
     the window suppresses the send. Lookup failure = no suppression. */
  let alreadySent = false;
  try {
    alreadySent = await fetchRecentSent(deps, hash, startedAt.getTime());
  } catch {
    alreadySent = false;
  }
  if (alreadySent) {
    delivery = { ...delivery, suppressed_count: delivery.suppressed_count + 1 };
    logDecision({ decision: 'suppressed_duplicate', alert_hash: hash, kind: alert.kind, provider: deps.transport.name });
    await recordDeliveryBestEffort(deps, {
      alert_hash: hash, kind: alert.kind, provider: deps.transport.name, status: 'suppressed',
      detail: { attempts: 0, dedupe_window_ms: DELIVERY_DEDUPE_WINDOW_MS },
    });
    return { status: 'suppressed_duplicate', delivery, attempts: 0 };
  }

  const text = renderAlertText(alert);
  let made = 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const at = now();
    const result = await deps.transport.send(deps.chatId, text);
    made += 1;

    const status: AlertAttemptStatus = result.ok ? 'accepted_by_provider' : classifyStatus(result.status);
    const record: AlertAttempt = AlertAttemptSchema.parse({
      alert_id: alert.alert_id,
      attempt,
      at: at.toISOString(),
      status,
      ...(result.status !== undefined ? { provider_status: result.status } : {}),
      ...(result.error !== undefined ? { error: result.error } : {}),
    });

    delivery = {
      ...delivery,
      attempts: [...delivery.attempts, record],
      last_at: at.toISOString(),
    };

    await audit({
      event_id: `evt_${randomUUID().replace(/-/g, '').slice(0, 12)}` as AuditEvent['event_id'],
      at: at.toISOString(),
      type: result.ok ? 'alert_dispatched' : 'alert_failed',
      actor: 'service',
      detail: {
        alert_id: alert.alert_id,
        kind: alert.kind,
        severity: alert.severity,
        attempt: String(attempt),
        provider: deps.transport.name,
        status,
        ...(result.status !== undefined ? { provider_status: String(result.status) } : {}),
        ...(result.error !== undefined ? { error: result.error } : {}),
      },
    });

    if (result.ok) {
      delivery = { ...delivery, status: 'accepted_by_provider' };
      logDecision({ decision: 'accepted_by_provider', alert_hash: alertHash(alert.alert_id), attempts: made });
      await recordDeliveryBestEffort(deps, {
        alert_hash: hash, kind: alert.kind, provider: deps.transport.name, status: 'sent',
        detail: { attempts: made, ...(result.status !== undefined ? { provider_status: result.status } : {}) },
      });
      return { status: 'accepted_by_provider', delivery, attempts: made };
    }

    const exhausted = attempt === MAX_ATTEMPTS;
    if (status === 'permanent_failure' || exhausted) {
      delivery = { ...delivery, status: 'failed' };
      logDecision({ decision: 'failed', alert_hash: alertHash(alert.alert_id), attempts: made });
      await recordDeliveryBestEffort(deps, {
        alert_hash: hash, kind: alert.kind, provider: deps.transport.name, status: 'failed',
        detail: {
          attempts: made,
          attempt_status: status,
          ...(result.status !== undefined ? { provider_status: result.status } : {}),
          ...(result.error !== undefined ? { error: result.error.slice(0, 200) } : {}),
        },
      });
      return { status: 'failed', delivery, attempts: made };
    }

    await sleep(nextDelayMs(attempt, result.retry_after, jitter));
  }

  /* Unreachable: the loop returns on the last attempt. Kept so the type is
     exhaustive rather than relying on MAX_ATTEMPTS staying above zero. */
  delivery = { ...delivery, status: 'failed' };
  logDecision({ decision: 'failed', alert_hash: alertHash(alert.alert_id), attempts: made });
  return { status: 'failed', delivery, attempts: made };
}
