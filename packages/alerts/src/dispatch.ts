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
 * Delivery persistence gap: the backend has no alert_deliveries table or
 * endpoint, so claim / suppressed-duplicate counting / save have NO durable
 * home after the legacy JSON store retirement. This module therefore does
 * not fabricate persisted deliveries: attempts and decisions are emitted as
 * structured stderr JSON lines (alert identified by a short hash, never the
 * raw id sequence), and the returned `delivery` is an in-memory record for
 * this call only. Consequence, stated honestly: duplicate suppression
 * across scans no longer happens — the same alert in the same dedupe bucket
 * is sent again on the next scan until an `alert_deliveries` table lands.
 * Likewise `appendAudit` has no backend endpoint here; the default audit
 * sink is the same structured stderr line. Nothing is claimed persisted.
 */
export const DISPATCH_STALE_MS = 5 * 60 * 1000;

export interface DispatchDeps {
  transport: AlertTransport;
  /** Target chat. Required even for the fake transport, so the shape is honest. */
  chatId: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  jitter?: () => number;
  /** Injected in tests to capture audit events. Default: structured stderr line. */
  audit?: (event: AuditEvent) => Promise<void>;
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
 * No delivery claim is recorded anywhere durable — see the gap note above.
 */
export async function dispatchAlert(alert: Alert, deps: DispatchDeps): Promise<DispatchOutcome> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? defaultSleep;
  const jitter = deps.jitter ?? Math.random;
  const audit = deps.audit ?? defaultAudit;

  const startedAt = now();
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
      return { status: 'accepted_by_provider', delivery, attempts: made };
    }

    const exhausted = attempt === MAX_ATTEMPTS;
    if (status === 'permanent_failure' || exhausted) {
      delivery = { ...delivery, status: 'failed' };
      logDecision({ decision: 'failed', alert_hash: alertHash(alert.alert_id), attempts: made });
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
