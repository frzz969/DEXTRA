/*
 * Live-backend suite (un-quarantined): approval challenges minted and consumed
 * by the FastAPI gateway, exercised through the MCP handlers.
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
 *   DEXTRA_TEST_OPS_TOKEN     approver credential (principal != plan creator)
 *   DEXTRA_TEST_AGENT_TOKEN   plan-creator credential: seeds plans via REST
 *                             POST /office-agent/plans, so the ops approver is
 *                             never the creator (self-approval is denied
 *                             server-side, including at challenge mint).
 * Run:  node --experimental-strip-types --test apps/mcp-server/tests/approval-challenge.test.ts
 *
 * Fixture notes / limitations:
 * - Each test seeds its own plan with a unique request_id (random suffix), so
 *   runs do not collide. There is no cleanup endpoint: seeded plans remain in
 *   the dev database after the run. Use a disposable dev DB.
 * - Challenge TTL is fixed server-side (10 minutes, no API to mint an
 *   already-expired challenge), so expiry-rejection is not covered here;
 *   APPROVAL_CHALLENGE_EXPIRED is exercised by the backend unit tests.
 * - Approver-binding cannot be varied with a single ops credential, so that
 *   case is covered via a tampered code (same challenge id, wrong code),
 *   which the backend reports as APPROVAL_CHALLENGE_MISMATCH.
 * - Behaviour covered: client-minted tokens refused; server challenge
 *   approves once and issues a mandate (verified via REST GET /mandates);
 *   single-use; plan binding; code binding; request tool returns the token
 *   to the MCP caller; agent scope cannot request a challenge.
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

/** Seed a plan directly via REST as the agent (creator) principal. */
async function makePlan(): Promise<{ plan_id: string; plan_hash: string; actions: any[] }> {
  const suffix = uniqueSuffix();
  const requestId = `req_challenge_${suffix}`;
  const created = await rest(agentToken, 'POST', '/office-agent/plans', {
    request_id: requestId,
    plan_id: `plan_challenge_${suffix}`,
    source: { origin: 'mcp_approval_challenge_test', intent: 'kirim notulen rapat ke Budi' },
    document: {},
    findings: [],
    validation: { origin: 'mcp_approval_challenge_test' },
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
        source_ref: { origin: 'mcp_approval_challenge_test' },
      },
    ],
  });
  assert.ok(created?.plan_id, JSON.stringify(created));
  return created;
}

/** Mint a challenge through the MCP handler (ops scope), as a real caller would. */
async function mintChallenge(plan: { plan_id: string }): Promise<any> {
  const res = await handleTool(
    'request_approval_challenge',
    { plan_id: plan.plan_id },
    'ops',
  );
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.data;
}

function submit(plan: { plan_id: string; plan_hash: string }, approval_token: string) {
  return handleTool(
    'submit_approval',
    { plan_id: plan.plan_id, plan_hash: plan.plan_hash, decision: 'approve', approval_token },
    'ops',
  );
}

describe('approval challenges against live FastAPI backend', () => {
  testLive('a client-minted token is refused even when it looks plausible', async () => {
    const plan = await makePlan();
    const res = await submit(plan, `apt_${Date.now()}`);
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal(res.error.code, 'APPROVAL_CHALLENGE_MISSING');
  });

  testLive('a server-issued challenge approves once and issues a mandate', async () => {
    const plan = await makePlan();
    const challenge = await mintChallenge(plan);
    const res = await submit(plan, challenge.approval_token);
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.data.status, 'granted');
    assert.ok(res.data.mandate_id, 'approval must issue a mandate');

    // Gateway is the source of truth: the mandate must exist via REST too.
    const mandate = await rest(opsToken, 'GET', `/mandates/${encodeURIComponent(res.data.mandate_id)}`);
    assert.equal(mandate?.id, res.data.mandate_id);
    assert.equal(mandate?.plan_id, plan.plan_id);
  });

  testLive('the same challenge cannot be used twice', async () => {
    const plan = await makePlan();
    const challenge = await mintChallenge(plan);
    assert.equal((await submit(plan, challenge.approval_token)).ok, true);
    const second = await submit(plan, challenge.approval_token);
    assert.equal(second.ok, false, JSON.stringify(second));
    assert.equal(second.error.code, 'APPROVAL_CHALLENGE_CONSUMED');
  });

  testLive('a challenge for one plan cannot approve another', async () => {
    const first = await makePlan();
    const second = await makePlan();
    const challenge = await mintChallenge(first);
    const res = await submit(second, challenge.approval_token);
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal(res.error.code, 'APPROVAL_CHALLENGE_MISMATCH');
  });

  testLive('a tampered challenge code is refused', async () => {
    const plan = await makePlan();
    const challenge = await mintChallenge(plan);
    const [challengeId, code] = String(challenge.approval_token).split('.');
    const wrongCode = code === '000000' ? '999999' : '000000';
    const res = await submit(plan, `${challengeId}.${wrongCode}`);
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal(res.error.code, 'APPROVAL_CHALLENGE_MISMATCH');
  });

  testLive('the request tool returns challenge_id, expiry and the token to the caller', async () => {
    const plan = await makePlan();
    const res = await handleTool(
      'request_approval_challenge',
      { plan_id: plan.plan_id, plan_hash: plan.plan_hash },
      'ops',
    );
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.ok(res.data.challenge_id);
    assert.ok(res.data.expires_at);
    // The MCP caller presents the token to submit_approval, so the handler
    // returns it; the raw 6-digit code must never appear as its own field.
    assert.ok(res.data.approval_token, 'token is returned to the MCP caller');
    assert.equal(res.data.code, undefined, 'raw code is not returned separately');
  });

  testLive('the agent scope cannot request an approval challenge', async () => {
    const res = await handleTool(
      'request_approval_challenge',
      { plan_id: 'plan_x', plan_hash: 'hash_x' },
      'agent',
    );
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'ACTION_NOT_ALLOWED');
  });
});
