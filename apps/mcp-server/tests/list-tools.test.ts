/*
 * Live-backend suite (un-quarantined): list_plans/list_mandates ordering,
 * status filter and limit handling through the MCP handlers against the
 * FastAPI gateway.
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
 *   DEXTRA_TEST_AGENT_TOKEN   plan-creator credential: seeds plans via REST
 *                             POST /office-agent/plans, so the ops approver is
 *                             never the creator (self-approval is denied
 *                             server-side). Also used to mint the one mandate
 *                             below, via the approve flow (execution-flow
 *                             suite pattern).
 * Run:  node --experimental-strip-types --test apps/mcp-server/tests/list-tools.test.ts
 *
 * Fixture notes / limitations:
 * - Each test seeds its own plans/mandate under a unique marker (random
 *   suffix in source.intent, searched server-side via `q`) and asserts only
 *   that scoped set: a shared dev DB holds rows from earlier runs and has no
 *   delete endpoint, so seeded rows remain after the run. Use a disposable
 *   dev DB.
 * - Adapted to current backend semantics (handlers.ts mappers):
 *   mapPlan exposes no intent text (always ''), so ordering is asserted on
 *   plan_id/created_at, not on body content. Status vocabulary is the
 *   contract enum: backend `received` reads as `DRAFT`; the handler maps
 *   contract statuses back for the backend query and passes unknown values
 *   through (still an honest empty set).
 * - Behaviour covered: list_plans newest-first ordering, status filter,
 *   limit handling (total = full filtered count); list_mandates array shape
 *   and no fabricated `uses` count (mapMandate exposes no usage field).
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

/** Seed one plan via REST as the agent (creator) principal, tagged with `marker`. */
async function makePlan(marker: string, suffix: string): Promise<any> {
  const created = await rest(agentToken, 'POST', '/office-agent/plans', {
    request_id: `req_list_${suffix}`,
    plan_id: `plan_list_${suffix}`,
    source: { origin: 'mcp_list_tools_test', intent: `kirim notulen rapat ke Budi ${marker}` },
    document: {},
    findings: [],
    validation: { origin: 'mcp_list_tools_test' },
    actions: [
      {
        action_id: 'action_001',
        action_type: 'send_email',
        params: {
          to: 'b***@kenari.co.id',
          subject: 'Notulen Rapat',
          body: `Isi untuk ${marker}.`,
          channel: 'email',
          timezone: 'Asia/Jakarta',
          target: {
            contact_id: 'c_budi_fin',
            display_name: 'Budi Santoso',
            channel: 'email',
            masked_address: 'b***@kenari.co.id',
          },
          schedule: { start_at: '2026-11-04T09:00:00+07:00', timezone: 'Asia/Jakarta', all_day: false },
          content: { subject: 'Notulen Rapat', body: `Isi untuk ${marker}.`, locale: 'id-ID' },
        },
        source_ref: { origin: 'mcp_list_tools_test' },
      },
    ],
  });
  assert.ok(created?.plan_id, JSON.stringify(created));
  return created;
}

/** Seed two plans under one unique marker; returns them oldest-first. */
async function seedTwoPlans(): Promise<{ marker: string; first: any; second: any }> {
  const marker = `listmark_${uniqueSuffix()}`;
  const first = await makePlan(marker, uniqueSuffix());
  // Keep created_at distinct so the newest-first assertion is not tie-dependent.
  await new Promise((resolve) => setTimeout(resolve, 15));
  const second = await makePlan(marker, uniqueSuffix());
  return { marker, first, second };
}

/** Approve one seeded plan (challenge -> submit_approval) to mint its mandate. */
async function approvePlan(plan: any): Promise<string> {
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
  assert.ok(approved.data.mandate_id, 'approval must issue a mandate');
  return approved.data.mandate_id as string;
}

describe('list tools against live FastAPI backend', () => {
  testLive('list_plans returns saved plans newest first', async () => {
    const { marker, first, second } = await seedTwoPlans();

    const res = await handleTool('list_plans', { q: marker, limit: 200 }, 'ops');
    assert.equal(res.ok, true, JSON.stringify(res));
    const plans = res.data.plans;
    assert.equal(plans.length, 2);
    assert.equal(res.data.total, 2);
    assert.equal(plans[0].plan_id, second.plan_id, 'newest plan comes first');
    assert.equal(plans[1].plan_id, first.plan_id);
    for (let i = 1; i < plans.length; i += 1) {
      assert.ok(
        Date.parse(plans[i - 1].created_at) >= Date.parse(plans[i].created_at),
        'plans must be sorted by created_at descending',
      );
    }
  });

  testLive('list_plans honours the status filter', async () => {
    const { marker } = await seedTwoPlans();

    const all = await handleTool('list_plans', { q: marker, limit: 200 }, 'ops');
    assert.equal(all.ok, true, JSON.stringify(all));
    const target = all.data.plans[0].status as string;
    // Freshly seeded plans are backend `received`, which mapPlan reads as DRAFT.
    assert.equal(target, 'DRAFT');

    const filtered = await handleTool('list_plans', { q: marker, status: target, limit: 200 }, 'ops');
    assert.equal(filtered.ok, true);
    assert.ok(filtered.data.plans.length > 0);
    assert.ok(filtered.data.plans.every((p: any) => p.status === target));

    const none = await handleTool('list_plans', { q: marker, status: 'NO_SUCH_STATUS', limit: 200 }, 'ops');
    assert.equal(none.ok, true);
    assert.equal(none.data.plans.length, 0);
    assert.equal(none.data.total, 0);
  });

  testLive('list_plans honours the limit', async () => {
    const { marker } = await seedTwoPlans();

    const res = await handleTool('list_plans', { q: marker, limit: 1 }, 'ops');
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.data.plans.length, 1);
    assert.equal(res.data.total, 2, 'total reports the full count, not the page');
  });

  testLive('list_mandates returns an array and never invents a usage count', async () => {
    const { first } = await seedTwoPlans();
    const mandateId = await approvePlan(first);

    // Mandate q searches plan_id server-side, scoping this to the seeded plan.
    const res = await handleTool('list_mandates', { q: first.plan_id, limit: 200 }, 'ops');
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.ok(Array.isArray(res.data.mandates));
    assert.ok(res.data.mandates.length >= 1, 'the seeded approval must have issued a mandate');
    assert.ok(res.data.mandates.some((m: any) => m.mandate_id === mandateId));
    for (const mandate of res.data.mandates) {
      assert.ok(typeof mandate.mandate_id === 'string');
      assert.ok(typeof mandate.status === 'string');
      assert.equal('uses' in mandate, false, 'the backend does not track consumption');
    }
  });
});
