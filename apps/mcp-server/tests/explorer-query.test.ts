/*
 * Live-backend suite (un-quarantined): Data Explorer read tools through the
 * MCP handlers against the FastAPI gateway — q/status/offset semantics on
 * list_plans, list_mandates, list_executions and get_audit_log; filter must
 * run before pagination, or search silently scans only the visible page.
 * That ordering intent is preserved: the search tests look for a row that
 * only exists on the last page of the newest-first list.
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
 *   DEXTRA_TEST_OPS_TOKEN     approver/issuer credential (principal != creator);
 *                             also the audit reader (view_audit)
 *   DEXTRA_TEST_AGENT_TOKEN   plan-creator credential: seeds plans via REST
 *                             POST /office-agent/plans and owns/executes the
 *                             seeded mandate (execution-flow suite pattern)
 * Run:  node --experimental-strip-types --test apps/mcp-server/tests/explorer-query.test.ts
 *
 * Fixture notes / limitations:
 * - Plans are seeded lazily (once, memoized) under one unique marker (random
 *   suffix in source.intent, searched server-side via `q`); assertions scope
 *   to that marker because a shared dev DB keeps rows from earlier runs and
 *   has no delete endpoint. Seeded rows remain after the run. Use a
 *   disposable dev DB. TOTAL_PLANS is 12 (was 30 through the local store);
 *   the pagination/search semantics under test do not depend on the count.
 * - Dropped/adapted store-only behaviour:
 *   * mapPlan exposes no intent text (always ''), so search hits are asserted
 *     by plan_id, not by matching intent text.
 *   * Arbitrary audit events can no longer be appended (the store's
 *     appendAudit, and per-event type/detail seeding, are gone; the gateway
 *     has no generic ingest). Audit coverage instead uses the real events a
 *     seeded approve+execute flow writes (office_plan_received,
 *     approval_challenge_created/consumed, approval_recorded,
 *     mandate_issued), scoped by the unique plan_id `q` searches. Detail
 *     search is asserted via the challenge_id carried in detail_json.
 *   * Plan status vocabulary is the contract enum (backend `received` reads
 *     as `DRAFT`); mandates read `active` for issued/approved/executing.
 * - Behaviour covered: total over the filtered set, offset pages without
 *   overlap, search-before-pagination (incl. last-page hit, search+page,
 *   case-insensitivity, empty result), limit clamped to 500 server-side,
 *   offset past the end, negative offset rejected, audit search (type and
 *   detail) + tail pagination + whole-chain integrity, mandates/executions
 *   offset envelope, and argument validation (q length/type, limit
 *   sign/finiteness, clamp-not-reject) with authorization checked first.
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

const TOTAL_PLANS = 12;

interface Seeded {
  marker: string;
  plans: any[];
  mandateId: string;
  challengeId: string;
}

let seededPromise: Promise<Seeded> | null = null;

/** Seed TOTAL_PLANS plans once (marker-scoped), then approve+execute plan 0. */
function ensureSeeded(): Promise<Seeded> {
  seededPromise ??= (async () => {
    const marker = `exploremark_${uniqueSuffix()}`;
    const plans: any[] = [];
    for (let index = 0; index < TOTAL_PLANS; index += 1) {
      const suffix = uniqueSuffix();
      const created = await rest(agentToken, 'POST', '/office-agent/plans', {
        request_id: `req_explorer_${suffix}`,
        plan_id: `plan_explorer_${suffix}`,
        source: { origin: 'mcp_explorer_query_test', intent: `eksplorasi ${marker} data nomor ${index}` },
        document: {},
        findings: [],
        validation: { origin: 'mcp_explorer_query_test' },
        actions: [
          {
            action_id: 'action_001',
            action_type: 'send_email',
            params: {
              to: 'b***@kenari.co.id',
              subject: `Subjek ${index}`,
              body: `Isi ${index}.`,
              channel: 'email',
              timezone: 'Asia/Jakarta',
              target: {
                contact_id: 'c_budi_fin',
                display_name: 'Budi Santoso',
                channel: 'email',
                masked_address: 'b***@kenari.co.id',
              },
              schedule: { start_at: '2026-11-04T09:00:00+07:00', timezone: 'Asia/Jakarta', all_day: false },
              content: { subject: `Subjek ${index}`, body: `Isi ${index}.`, locale: 'id-ID' },
            },
            source_ref: { origin: 'mcp_explorer_query_test' },
          },
        ],
      });
      assert.ok(created?.plan_id, JSON.stringify(created));
      plans.push(created);
    }

    // Approve plan 0 through the MCP handlers: writes the audit events and
    // mandate the audit/mandate assertions below scope to.
    const plan = plans[0];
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
    const mandateId = approved.data.mandate_id as string;
    assert.ok(mandateId, 'approval must issue a mandate');

    // Execute as the mandate owner (plan creator), execution-flow pattern.
    const actionId = plan.actions[0].action_id;
    const executed = await handleTool(
      'execute_action',
      { mandate_id: mandateId, action_id: actionId, execution_key: `${mandateId}:${actionId}` },
      'ops',
      agentToken,
    );
    assert.equal(executed.ok, true, JSON.stringify(executed));

    return { marker, plans, mandateId, challengeId: challenge.data.challenge_id as string };
  })();
  return seededPromise;
}

async function listPlans(args: Record<string, unknown>) {
  const result = await handleTool('list_plans', args, 'ops');
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.data as {
    plans: Array<{ plan_id: string; intent: string }>;
    total: number;
    offset: number;
    limit: number;
  };
}

describe('data explorer against live FastAPI backend', () => {
  testLive('total mencerminkan seluruh hasil, bukan panjang halaman', async () => {
    const { marker } = await ensureSeeded();
    const page = await listPlans({ q: marker, limit: 5 });
    assert.equal(page.plans.length, 5);
    assert.equal(page.total, TOTAL_PLANS, 'total harus jumlah seluruh plan dalam marker');
  });

  testLive('offset mengambil halaman berikutnya tanpa tumpang tindih', async () => {
    const { marker } = await ensureSeeded();
    const first = await listPlans({ q: marker, limit: 10, offset: 0 });
    const second = await listPlans({ q: marker, limit: 10, offset: 10 });

    assert.equal(first.plans.length, 10);
    assert.equal(second.plans.length, TOTAL_PLANS - 10);
    assert.equal(second.offset, 10);

    const firstIds = new Set(first.plans.map((p) => p.plan_id));
    const overlap = second.plans.filter((p) => firstIds.has(p.plan_id));
    assert.equal(overlap.length, 0, 'halaman kedua tidak boleh memuat baris halaman pertama');
  });

  testLive('pencarian menemukan baris yang tidak ada di halaman pertama', async () => {
    /*
     * `${marker} nomor 0` hanya ada di plan pertama yang dibuat — plan tertua,
     * jadi berada di halaman TERAKHIR karena daftar diurutkan terbaru-dulu.
     * Kalau server memotong halaman dulu baru mencari, hasilnya kosong.
     * mapPlan tidak mengekspos intent (selalu ''), jadi kecocokan dibuktikan
     * lewat plan_id.
     */
    const { marker, plans } = await ensureSeeded();
    const search = await listPlans({ limit: 5, q: `${marker} nomor 0` });
    assert.equal(search.total, 1, 'harus ketemu tepat satu plan');
    assert.equal(search.plans[0]!.plan_id, plans[0].plan_id);
  });

  testLive('pencarian dan paginasi bisa dipakai bersama', async () => {
    const { marker } = await ensureSeeded();
    const all = await listPlans({ q: `eksplorasi ${marker} data`, limit: 500 });
    assert.equal(all.total, TOTAL_PLANS, 'kata kunci ini ada di semua plan');

    const page = await listPlans({ q: `eksplorasi ${marker} data`, limit: 7, offset: 7 });
    assert.equal(page.plans.length, TOTAL_PLANS - 7);
    assert.equal(page.total, TOTAL_PLANS, 'total tetap jumlah hasil filter, bukan sisa halaman');
  });

  testLive('pencarian tidak peka huruf besar-kecil', async () => {
    const { marker } = await ensureSeeded();
    const lower = await listPlans({ q: `${marker} nomor 0` });
    const upper = await listPlans({ q: `${marker.toUpperCase()} NOMOR 0` });
    assert.equal(upper.total, lower.total);
    assert.equal(upper.total, 1);
  });

  testLive('kata kunci tanpa hasil mengembalikan nol, bukan halaman penuh', async () => {
    const empty = await listPlans({ q: 'kata-yang-pasti-tidak-ada-xyz' });
    assert.equal(empty.total, 0);
    assert.equal(empty.plans.length, 0);
  });

  testLive('limit di atas batas dipotong server, bukan diterima apa adanya', async () => {
    const page = await listPlans({ limit: 100_000 });
    assert.equal(page.limit, 500, 'batas halaman ditegakkan di server');
    assert.ok(page.plans.length <= 500);
  });

  testLive('offset melewati akhir data menghasilkan halaman kosong, bukan galat', async () => {
    const { marker } = await ensureSeeded();
    const page = await listPlans({ q: marker, offset: 10_000 });
    assert.equal(page.plans.length, 0);
    assert.equal(page.total, TOTAL_PLANS, 'total tetap benar');
  });

  testLive('offset negatif ditolak, bukan diam-diam dianggap nol', async () => {
    /*
     * Sebelumnya nilai ini dijepit ke 0. Menjepit berarti pemanggil yang salah
     * menerima halaman pertama dan tidak pernah tahu offset-nya diabaikan — pada
     * halaman kedua itu berarti baris yang sama muncul lagi. Sekarang galat.
     */
    const page = await handleTool('list_plans', { offset: -50, limit: 3 }, 'ops');
    assert.equal(page.ok, false);
    assert.equal(page.error.code, 'INVALID_ARGUMENT');
  });

  testLive('audit log: pencarian mencakup tipe event dan isi detail', async () => {
    const { plans, challengeId } = await ensureSeeded();
    const planId = plans[0].plan_id;

    // Scoped by the unique plan_id: every real event this flow wrote for plan 0.
    const result = await handleTool('get_audit_log', { q: planId, limit: 500 }, 'ops');
    assert.equal(result.ok, true, JSON.stringify(result));
    const data = result.data as {
      events: Array<{ type: string; plan_id?: string; detail: Record<string, string> }>;
      total: number;
      scanned: number;
      integrity: { ok: boolean };
    };

    assert.ok(data.total > 0, 'harus ada event untuk plan yang di-approve');
    assert.equal(data.total, data.events.length);
    for (const event of data.events) {
      // office_plan_received carries the plan in resource/detail._resource, the
      // approval-flow events carry plan_id proper (mapAuditEvent).
      assert.ok(
        event.plan_id === planId || event.detail?._resource === planId,
        'semua event hasil pencarian milik plan ini',
      );
    }
    assert.ok(
      data.events.some((e) => e.type === 'approval_challenge_created'),
      'pencarian harus menemukan event berdasarkan tipenya',
    );
    assert.ok(data.scanned >= data.total, 'scanned adalah ukuran seluruh log yang dibaca');

    /* Detail ikut dicari: challenge_id hanya ada di dalam detail_json. */
    const byDetail = await handleTool('get_audit_log', { q: challengeId, limit: 500 }, 'ops');
    assert.equal(byDetail.ok, true, JSON.stringify(byDetail));
    const detailData = byDetail.data as { total: number; events: Array<{ detail: Record<string, string> }> };
    assert.ok(detailData.total >= 1, 'pencarian harus menjangkau isi detail');
    assert.ok(detailData.events.every((e) => e.detail?.challenge_id === challengeId));
  });

  testLive('audit log: halaman dihitung dari ekor, jadi halaman kedua lebih tua', async () => {
    const { plans } = await ensureSeeded();
    const planId = plans[0].plan_id;
    const newest = await handleTool('get_audit_log', { q: planId, limit: 2, offset: 0 }, 'ops');
    const older = await handleTool('get_audit_log', { q: planId, limit: 2, offset: 2 }, 'ops');
    assert.equal(newest.ok, true, JSON.stringify(newest));
    assert.equal(older.ok, true, JSON.stringify(older));

    const a = (newest.data as { events: Array<{ at: string; event_id: string }> }).events;
    const b = (older.data as { events: Array<{ at: string; event_id: string }> }).events;

    assert.equal(a.length, 2);
    assert.equal(b.length, 2);
    const aIds = new Set(a.map((e) => e.event_id));
    assert.equal(b.filter((e) => aIds.has(e.event_id)).length, 0, 'halaman tidak boleh tumpang tindih');

    /* Log diurutkan lama→baru; halaman "kedua" harus berisi event yang lebih tua. */
    assert.ok(Date.parse(b[b.length - 1]!.at) <= Date.parse(a[0]!.at));
  });

  testLive('audit log: integritas tetap dihitung atas SELURUH log, bukan halaman', async () => {
    const page = await handleTool('get_audit_log', { limit: 2, offset: 0 }, 'ops');
    assert.equal(page.ok, true, JSON.stringify(page));
    const data = page.data as { events: unknown[]; integrity: { verified: number; ok: boolean } };
    assert.equal(data.events.length, 2);
    assert.ok(
      data.integrity.verified > 2,
      'verdict harus mencakup seluruh rantai, bukan dua event yang ditampilkan',
    );
    assert.equal(data.integrity.ok, true);
  });

  testLive('mandat dan eksekusi menerima offset tanpa mengubah bentuk respons', async () => {
    const { mandateId } = await ensureSeeded();

    const mandates = await handleTool('list_mandates', { mandate_id: mandateId, limit: 2, offset: 0 }, 'ops');
    assert.equal(mandates.ok, true, JSON.stringify(mandates));
    const mandateData = mandates.data as { mandates: unknown[]; total: number; offset: number; limit: number };
    assert.equal(mandateData.offset, 0);
    assert.equal(mandateData.limit, 2);
    assert.equal(mandateData.total, 1);
    assert.equal(mandateData.mandates.length, 1);

    const executions = await handleTool(
      'list_executions',
      { mandate_id: mandateId, limit: 2, offset: 0 },
      'ops',
      agentToken,
    );
    assert.equal(executions.ok, true, JSON.stringify(executions));
    const executionData = executions.data as {
      executions: unknown[];
      total: number;
      summary: { total: number };
    };
    assert.equal(executionData.total, 1);
    assert.equal(executionData.summary.total, executionData.total, 'ringkasan tetap atas seluruh hasil');
  });

  /*
   * P6.1 — validasi argumen.
   *
   * Sebelum ini argumen bertipe salah diabaikan diam-diam, dan `limit: -1` berarti
   * "seluruh berkas". Keduanya menghasilkan jawaban yang terlihat sah: seluruh isi
   * dikembalikan, dan pemanggil membacanya sebagai "semuanya cocok" atau sebagai
   * halaman yang kebetulan penuh.
   */
  testLive('q yang terlalu panjang ditolak, bukan dipotong', async () => {
    const long = 'a'.repeat(201);
    for (const tool of ['list_plans', 'list_mandates', 'list_executions', 'get_audit_log']) {
      const result = await handleTool(tool, { q: long }, 'ops');
      assert.equal(result.ok, false, `${tool} harus menolak q sepanjang 201 karakter`);
      assert.equal(result.error.code, 'INVALID_ARGUMENT');
      assert.ok(result.error.message.includes('200'), 'pesan harus menyebut batasnya');
    }
  });

  testLive('q tepat pada batas masih diterima', async () => {
    const atLimit = 'a'.repeat(200);
    const result = await handleTool('list_plans', { q: atLimit }, 'ops');
    assert.equal(result.ok, true, 'batas adalah 200, bukan 199');
    assert.equal(result.data.total, 0, 'tidak ada plan yang cocok, dan itu jawaban yang benar');
  });

  testLive('q bertipe salah ditolak, bukan diabaikan', async () => {
    const result = await handleTool('list_plans', { q: 123 }, 'ops');
    assert.equal(result.ok, false, 'q bukan string tidak boleh berarti "tanpa filter"');
    assert.equal(result.error.code, 'INVALID_ARGUMENT');
  });

  testLive('limit negatif tidak lagi berarti "semua"', async () => {
    const result = await handleTool('get_audit_log', { limit: -1 }, 'ops');
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'INVALID_ARGUMENT');
  });

  testLive('limit nol dan limit bukan angka ditolak', async () => {
    for (const limit of [0, Number.POSITIVE_INFINITY, Number.NaN]) {
      const result = await handleTool('list_plans', { limit }, 'ops');
      assert.equal(result.ok, false, `limit ${String(limit)} harus ditolak`);
      assert.equal(result.error.code, 'INVALID_ARGUMENT');
    }
  });

  testLive('limit di atas batas dijepit, tidak ditolak', async () => {
    /* Menolak `limit: 100000` akan mematahkan klien yang hanya ingin "sebanyak
       mungkin". Menjepitnya menjawab permintaan itu tanpa memuat seluruh berkas. */
    const result = await handleTool('list_plans', { limit: 100000 }, 'ops');
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.data.limit, 500);
  });

  testLive('penolakan argumen tidak memotong otorisasi', async () => {
    /* Token agent tidak memegang `view_audit`. Penolakan harus datang dari
       otorisasi dan terjadi SEBELUM argumen diperiksa: kalau urutannya terbalik,
       pemanggil tanpa izin bisa membedakan "tool tidak ada untuk saya" dari
       "argumen Anda salah" — dan perbedaan itu sendiri sudah membocorkan bahwa
       tool-nya ada. */
    const result = await handleTool('get_audit_log', { limit: -1 }, 'agent');
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'ACTION_NOT_ALLOWED');
    assert.ok(result.error.message.includes('not available'), 'penolakan otorisasi, bukan validasi argumen');
  });
});
