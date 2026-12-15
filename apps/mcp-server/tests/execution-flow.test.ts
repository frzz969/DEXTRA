/*
 * Live-backend suite (un-quarantined): approve -> execute flow through the
 * MCP handlers against the FastAPI gateway.
 *
 * This suite used to seed/assert through the retired TS JSON store. Handlers
 * now call FastAPI over HTTP (apps/mcp-server/src/api-client.ts), so the suite
 * cannot pass against a deleted store or without a backend. It is therefore
 * opt-in: when the harness env below is unset the whole suite registers as
 * skipped (0 failures); when set it runs against a real backend.
 *
 * Harness env (tokens are read from env only, never hardcoded or logged):
 *   DEXTRA_TEST_API_URL       origin of the FastAPI app, e.g. http://127.0.0.1:8000
 *                             (a trailing /api/v1 is stripped if present)
 *   DEXTRA_TEST_OPS_TOKEN     approver/issuer credential (principal != creator)
 *   DEXTRA_TEST_AGENT_TOKEN   plan-creator credential. Plans are seeded via
 *                             REST POST /office-agent/plans with this token,
 *                             because the backend denies self-approval and
 *                             sets the mandate owner to the plan creator:
 *                             the owner executes, the issuer (ops) revokes.
 *                             handleTool is called with scope 'ops' (tool
 *                             allowlist) plus this bearer token for execute,
 *                             which the gateway forwards as the caller.
 *                             The fixture credential must therefore hold the
 *                             execute capability server-side.
 * Run:  node --experimental-strip-types --test apps/mcp-server/tests/execution-flow.test.ts
 *
 * Fixture notes / limitations:
 * - Each plan uses a unique request_id (random suffix). There is no cleanup
 *   endpoint: seeded plans/mandates/executions (outbox artifacts) remain in
 *   the dev database. Use a disposable dev DB.
 * - Execution dispatch is the backend outbox simulation boundary: "sent"
 *   means the gateway accepted and dispatched to the outbox adapter, not a
 *   real external send. Evidence asserts the adapter result id, per the
 *   current backend result shape (the legacy store's evidence.message_id
 *   no longer exists; mapExecution exposes evidence.result_id).
 * - Denials surface through the current handler as ok:false with the
 *   gateway detail code (the legacy store returned ok:true with a blocked
 *   result). Assertions follow the current shape: revoked mandate ->
 *   MANDATE_REVOKED; unknown action -> an ACTION_* gateway code.
 * - list_executions ordering is backend pass-through (the handler does not
 *   re-sort), so this suite asserts the scoped set, not global ordering.
 * - Behaviour covered: approve -> execute success (verified via REST GET),
 *   mandate+action idempotency, revoked mandate blocks execution,
 *   out-of-mandate/unknown action blocked, list_executions scoping,
 *   client-minted approval token cannot issue a mandate.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const rawApiUrl = process.env.DEXTRA_TEST_API_URL ?? '';
const opsToken = process.env.DEXTRA_TEST_OPS_TOKEN ?? '';
const agentToken = process.env.DEXTRA_TEST_AGENT_TOKEN ?? '';
const live = rawApiUrl !== '' && opsToken !== '' && agentToken !== '';
const apiBase = rawApiUrl.replace(/\/+$/, '').replace(/\/api\/v1$/, '');

if (live) {
  // api-client/auth read these per call; align them with the test harness env.
  process.env.DEXTRA_API_URL = apiBase;
  process.env.DEXTRA_OPS_TOKEN = opsToken;
  process.env.DEXTRA_AGENT_TOKEN = agentToken;
}

// Import handlers only when live: their import chain needs workspace deps
// (zod via contracts). When skipped, bodies never run, so no import is needed
// and the suite can register as skipped even before `pnpm install`.
const handleTool: any = live
  ? (await import('../src/handlers.ts')).handleTool
  : async () => {
      throw new Error('unreachable: suite is skipped without live-backend env');
    };

const SKIP_REASON =
  'needs live FastAPI backend: set DEXTRA_TEST_API_URL, DEXTRA_TEST_OPS_TOKEN, DEXTRA_TEST_AGENT_TOKEN';

// Per-test skip (not describe.skip) so the runner reports each test as skipped.
function testLive(name: string, fn: () => Promise<void>): void {
  if (live) test(name, fn);
  else test(name, { skip: SKIP_REASON }, fn);
}

let sequence = 0;

function uniqueSuffix(): string {
  sequence += 1;
  return `${Date.now().toString(36)}_${sequence}_${randomBytes(4).toString('hex')}`;
}

async function rest(token: string, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${apiBase}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  assert.ok(res.ok, `${method} ${path} returned HTTP ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

/** Seed a plan directly via REST as the agent (creator/owner) principal. */
async function makePlan(): Promise<{ plan_id: string; plan_hash: string; actions: any[] }> {
  const suffix = uniqueSuffix();
  const created = await rest(agentToken, 'POST', '/office-agent/plans', {
    request_id: `req_exec_${suffix}`,
    plan_id: `plan_exec_${suffix}`,
    source: { origin: 'mcp_execution_flow_test', intent: 'kirim notulen rapat ke Budi' },
    document: {},
    findings: [],
    validation: { origin: 'mcp_execution_flow_test' },
    actions: [
      {
        action_id: 'action_001',
        action_type: 'send_email',
        params: {
          to: 'b***@kenari.co.id',
          subject: 'Notulen Rapat',
          body: 'Halo Budi, berikut notulen rapat.',
          channel: 'email',
          timezone: 'Asia/Jakarta',
          target: {
            contact_id: 'c_budi_fin',
            display_name: 'Budi Santoso',
            channel: 'email',
            masked_address: 'b***@kenari.co.id',
          },
          schedule: { start_at: '2026-11-04T09:00:00+07:00', timezone: 'Asia/Jakarta', all_day: false },
          content: { subject: 'Notulen Rapat', body: 'Halo Budi, berikut notulen rapat.', locale: 'id-ID' },
        },
        source_ref: { origin: 'mcp_execution_flow_test' },
      },
    ],
  });
  assert.ok(created?.plan_id, JSON.stringify(created));
  return created;
}

/** Mint a challenge through the MCP handler (ops = approver), then approve. */
async function approvedPlan(): Promise<{ plan: any; mandateId: string }> {
  const plan = await makePlan();
  const challenge = await handleTool('request_approval_challenge', { plan_id: plan.plan_id }, 'ops');
  assert.equal(challenge.ok, true, JSON.stringify(challenge));

  const approved = await handleTool(
    'submit_approval',
    {
      plan_id: plan.plan_id,
      plan_hash: plan.plan_hash,
      decision: 'approve',
      approval_token: challenge.data.approval_token,
    },
    'ops',
  );
  assert.equal(approved.ok, true, JSON.stringify(approved));
  assert.ok(approved.data.mandate_id, 'approval should issue a mandate');
  return { plan, mandateId: approved.data.mandate_id as string };
}

/** Execute as the mandate owner (plan creator), through the MCP handler. */
function execute(mandateId: string, actionId: string, executionKey: string) {
  return handleTool(
    'execute_action',
    { mandate_id: mandateId, action_id: actionId, execution_key: executionKey },
    'ops',
    agentToken,
  );
}

describe('execution flow against live FastAPI backend', () => {
  testLive('approve -> execute produces a sent result with evidence', async () => {
    const { plan, mandateId } = await approvedPlan();
    const actionId = plan.actions[0].action_id;

    const res = await execute(mandateId, actionId, `${mandateId}:${actionId}`);
    assert.equal(res.ok, true, JSON.stringify(res));
    const result = res.data.result;
    assert.equal(result.result, 'sent');
    assert.equal(result.reason_code, null);
    assert.ok(result.evidence.result_id, 'evidence must carry the adapter result id');
    assert.equal(result.mandate_id, mandateId);
    assert.equal(result.action_id, actionId);
    assert.ok(result.execution_id, 'evidence must carry the execution id');

    // Gateway is the source of truth: verify the execution via REST too.
    const stored = await rest(agentToken, 'GET', `/executions/${encodeURIComponent(result.execution_id)}`);
    assert.equal(stored?.id, result.execution_id);
    assert.equal(stored?.status, 'succeeded');
    assert.equal(stored?.mandate_id, mandateId);
  });

  testLive('executing the same mandate+action twice is idempotent', async () => {
    const { plan, mandateId } = await approvedPlan();
    const actionId = plan.actions[0].action_id;

    const first = await execute(mandateId, actionId, `${mandateId}:${actionId}`);
    const second = await execute(mandateId, actionId, `${mandateId}:${actionId}:retry`);

    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(
      second.data.result.execution_id,
      first.data.result.execution_id,
      'a repeat call must return the original execution, not a new one',
    );
  });

  testLive('a revoked mandate blocks execution', async () => {
    const { plan, mandateId } = await approvedPlan();
    const actionId = plan.actions[0].action_id;

    // Revoke as the issuer (ops approver).
    const revoked = await handleTool('revoke_mandate', { mandate_id: mandateId }, 'ops');
    assert.equal(revoked.ok, true, JSON.stringify(revoked));
    assert.equal(revoked.data.mandate.status, 'revoked');

    const stored = await rest(opsToken, 'GET', `/mandates/${encodeURIComponent(mandateId)}`);
    assert.equal(stored?.status, 'revoked');

    const res = await execute(mandateId, actionId, `${mandateId}:${actionId}`);
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal(res.error.code, 'MANDATE_REVOKED');
  });

  testLive('an action outside the mandate is blocked', async () => {
    const { mandateId } = await approvedPlan();
    const res = await execute(mandateId, 'action_999', `${mandateId}:action_999`);
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.match(res.error.code, /ACTION/, 'gateway must name the action problem');
  });

  testLive('list_executions reflects a real execution', async () => {
    const { plan, mandateId } = await approvedPlan();
    const actionId = plan.actions[0].action_id;
    const executed = await execute(mandateId, actionId, `${mandateId}:${actionId}`);
    assert.equal(executed.ok, true, JSON.stringify(executed));

    const all = await handleTool('list_executions', { mandate_id: mandateId, limit: 200 }, 'ops', agentToken);
    assert.equal(all.ok, true, JSON.stringify(all));
    assert.ok(all.data.executions.length > 0);

    const mine = all.data.executions.filter((e: any) => e.mandate_id === mandateId);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].result, 'sent');
    assert.equal(mine[0].action_id, actionId);
    assert.ok(all.data.executions.every((e: any) => e.mandate_id === mandateId));
  });

  testLive('a client-minted approval token cannot issue a mandate', async () => {
    const plan = await makePlan();
    const res = await handleTool(
      'submit_approval',
      {
        plan_id: plan.plan_id,
        plan_hash: plan.plan_hash,
        decision: 'approve',
        approval_token: 'apt_demo',
      },
      'ops',
    );
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal(res.error.code, 'APPROVAL_CHALLENGE_MISSING');
  });
});
