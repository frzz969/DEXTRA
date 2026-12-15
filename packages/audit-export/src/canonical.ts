import { createHash } from 'node:crypto';

import type { AuditEvent } from '../../contracts/src/audit.ts';

/**
 * Canonical payload for hashing an audit event.
 *
 * This was formerly copied from the retired TS store; the format is now
 * frozen. The verifier must stay usable on an export that came from another
 * machine, without dragging filesystem layout, `DEXTRA_DATA_DIR`, or zod
 * schemas along with it.
 *
 * Changing this payload changes the P4 export format. Do not change it
 * without a versioned migration that updates every consumer together.
 *
 * The field list is explicit and ordered. `JSON.stringify(event)` would depend
 * on property insertion order, so an event rebuilt by a different code path
 * would hash differently and the chain would appear broken for no reason.
 */
export function canonicalAuditPayload(event: AuditEvent, prevHash: string | null): string {
  return JSON.stringify([
    prevHash,
    event.event_id,
    event.at,
    event.type,
    event.actor,
    event.plan_id ?? null,
    event.mandate_id ?? null,
    event.action_id ?? null,
    event.plan_hash ?? null,
    event.reason_code ?? null,
    Object.keys(event.detail)
      .sort()
      .map((key) => [key, event.detail[key]]),
  ]);
}

export function auditHash(event: AuditEvent, prevHash: string | null): string {
  return createHash('sha256').update(canonicalAuditPayload(event, prevHash)).digest('hex');
}
