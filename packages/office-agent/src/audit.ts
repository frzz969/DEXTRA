import { randomUUID } from 'node:crypto';

import type { AuditActor, AuditEventType, ErrorCode } from '../../contracts/src/index.ts';

/**
 * Planner audit sink.
 *
 * The planner no longer writes to any shared audit chain. The default sink
 * emits one structured JSON line on console.error so a caller can capture it.
 * Known gap: these events are NOT part of the backend hash-chained audit log;
 * backend intake/plan endpoints audit server-side. Treat planner audit lines
 * as process diagnostics, not as the audit source of truth.
 */

let sequence = 0;

export function nextOfficeEventId(now = Date.now()): string {
  sequence += 1;
  return `evt_${now}_${sequence}`;
}

export interface OfficeAuditInput {
  type: AuditEventType;
  actor: AuditActor;
  at: string;
  plan_id?: string;
  plan_hash?: string;
  action_id?: string;
  reason_code?: ErrorCode;
  detail: Record<string, string>;
}

export type AuditSink = (event: Record<string, unknown>) => void | Promise<void>;

export const defaultAuditSink: AuditSink = (event) => {
  console.error(JSON.stringify(event));
};

export async function recordOfficeAudit(input: OfficeAuditInput, sink: AuditSink = defaultAuditSink): Promise<string> {
  const event_id = nextOfficeEventId();
  await sink({
    event_id,
    at: input.at,
    type: input.type,
    actor: input.actor,
    ...(input.plan_id === undefined ? {} : { plan_id: input.plan_id }),
    ...(input.plan_hash === undefined ? {} : { plan_hash: input.plan_hash }),
    ...(input.action_id === undefined ? {} : { action_id: input.action_id }),
    ...(input.reason_code === undefined ? {} : { reason_code: input.reason_code }),
    detail: input.detail,
  });
  return event_id;
}

/** Id sesi klarifikasi. Stabil per request supaya retry tidak menggandakan sesi. */
export function newSessionId(requestId: string): string {
  const suffix = requestId.replace(/^req_/, '');
  return `cls_${suffix.length > 0 ? suffix : randomUUID().slice(0, 8)}`;
}
