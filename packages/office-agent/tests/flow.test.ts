import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PLANNER_CONTEXT, AMBIGUOUS_DOCUMENT, CLEAN_DOCUMENT } from './helpers.ts';
import { runOfficeAgent } from '../src/run.ts';
import { handleOfficeAgentTool, OFFICE_AGENT_CAPABILITY } from '../src/integration.ts';
import { resetSessionStore } from '../src/state.ts';

/*
 * Planner-only flow tests. Persistence, approval, mandate issuance, and
 * execution are backend concerns now (deterministic backend intake), so this
 * file asserts only what the pure planner returns: clarification, plan,
 * validation, policy findings, and audit-sink events. Persistence and
 * mandate flows are covered by their owning backend tests.
 */

const NOW = new Date('2026-11-03T02:00:00.000Z');
const CTX = { context: PLANNER_CONTEXT, now: NOW };

let seq = 0;
function requestId(): string {
  seq += 1;
  return `req_flow${String(seq).padStart(2, '0')}`;
}

function doc(content: string, filename = 'notulen.md') {
  return { filename, content };
}

function captureAudit() {
  const events: Array<Record<string, unknown>> = [];
  return {
    events,
    sink: (event: Record<string, unknown>) => {
      events.push(event);
    },
  };
}

test('alur planner: dokumen ambigu → klarifikasi → jawaban → plan tervalidasi', async () => {
  resetSessionStore();
  const audit = captureAudit();

  const first = await runOfficeAgent(
    { request_id: requestId(), instruction: 'Tindak lanjuti notulen rapat', requester_principal_id: 'usr_nadia', document: doc(AMBIGUOUS_DOCUMENT) },
    { ...CTX, auditSink: audit.sink },
  );
  assert.equal(first.status, 'needs_clarification');
  assert.equal(first.plan, null, 'plan tidak boleh dibuat saat masih ambigu');
  assert.equal(first.session?.questions.length, 1);
  assert.equal(first.session?.questions[0]?.code, 'AMBIGUOUS_RECIPIENT');
  assert.equal(first.session?.questions[0]?.options.length, 2);
  const clarificationEvent = audit.events.find((event) => (event.detail as Record<string, string>)?.stage === 'clarification_requested');
  assert.ok(clarificationEvent, 'permintaan klarifikasi harus tercatat di audit sink');
  assert.equal(clarificationEvent?.type, 'plan_blocked');

  const answered = await runOfficeAgent(
    { request_id: first.session?.request_id ?? '', instruction: 'Tindak lanjuti notulen rapat', requester_principal_id: 'usr_nadia', document: doc(AMBIGUOUS_DOCUMENT) },
    { ...CTX, auditSink: audit.sink, answers: [{ question_id: 'clq_item_001_recipient', value: 'c_budi_fin' }] },
  );
  assert.equal(answered.status, 'plan_ready', JSON.stringify(answered.error));
  assert.equal(answered.validation.verdict, 'pass');
  assert.ok(answered.plan);
  assert.equal(answered.plan.actions[0]?.target.contact_id, 'c_budi_fin');
  assert.equal(answered.plan.actions[0]?.schedule.start_at, '2026-11-06T10:00:00+07:00');

  const createdEvents = audit.events.filter((event) => event.type === 'plan_created' && event.plan_id === answered.plan?.plan_id);
  assert.equal(createdEvents.length, 1, 'tepat satu plan_created');
  assert.equal(createdEvents[0]?.plan_hash, answered.plan.plan_hash);
  assert.equal((createdEvents[0]?.detail as Record<string, string>)?.requester, 'usr_nadia');
});

test('retry dengan isi sama deterministik: plan_id dan hash sama', async () => {
  resetSessionStore();
  const id = requestId();
  const input = { request_id: id, instruction: 'Tindak lanjuti notulen', requester_principal_id: 'usr_nadia', document: doc(CLEAN_DOCUMENT) };
  const first = await runOfficeAgent(input, CTX);
  const second = await runOfficeAgent(input, CTX);
  assert.equal(first.status, 'plan_ready');
  assert.equal(second.status, 'plan_ready');
  assert.equal(second.plan?.plan_id, first.plan?.plan_id);
  assert.equal(second.plan?.plan_hash, first.plan?.plan_hash);
  assert.equal(first.plan?.actions.length, 2);
});

test('kontak tidak dikenal/hint kosong tidak menghasilkan plan_ready diam-diam', async () => {
  resetSessionStore();
  const result = await runOfficeAgent(
    { request_id: requestId(), instruction: 'Kirim laporan ke Zzzorang pada 5 November pukul 10.00', requester_principal_id: 'usr_nadia' },
    CTX,
  );
  assert.notEqual(result.status, 'plan_ready');
});

test('permintaan yang sudah dijawab tetap terbaca terjawab pada panggilan berikutnya', async () => {
  resetSessionStore();
  const id = requestId();
  const ambiguous = { request_id: id, instruction: 'Tindak lanjuti notulen rapat', requester_principal_id: 'usr_nadia', document: doc(AMBIGUOUS_DOCUMENT) };

  const first = await runOfficeAgent(ambiguous, CTX);
  assert.equal(first.status, 'needs_clarification');

  const answered = await runOfficeAgent(ambiguous, {
    ...CTX,
    answers: [{ question_id: 'clq_item_001_recipient', value: 'c_budi_fin' }],
  });
  assert.equal(answered.status, 'plan_ready', JSON.stringify(answered.error));

  const again = await runOfficeAgent(ambiguous, CTX);
  assert.equal(again.status, 'plan_ready', JSON.stringify(again.error));
  assert.equal(again.plan?.plan_id, answered.plan?.plan_id);
});

test('office agent tidak punya jalan memanggil adapter secara langsung', async () => {
  const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
  const files = await readdir(srcDir);
  for (const file of files.filter((name) => name.endsWith('.ts'))) {
    const source = await readFile(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8');
    assert.ok(!/from '.*executor/.test(source), `${file} mengimpor executor`);
    assert.ok(!/from '.*adapters?\//.test(source), `${file} mengimpor adapter`);
    assert.ok(!/sendEmail\s*\(|createCalendarEvent\s*\(/.test(source), `${file} memanggil adapter`);
    assert.ok(!/executeAction\s*\(|handleTool\(\s*'execute_action'/.test(source), `${file} memanggil eksekusi`);
  }
  assert.equal(OFFICE_AGENT_CAPABILITY, 'create_request');
});

test('handler integrasi menolak permintaan tanpa principal terikat', async () => {
  const denied = await handleOfficeAgentTool(
    { request_id: 'req_no_principal' },
    { scope: 'agent', principal_id: null, org_id: 'org_kenari' },
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.ok === false ? denied.error.code : null, 'UNAUTHORIZED');
});

test('handler integrasi mengembalikan klarifikasi, bukan plan, saat ambigu', async () => {
  resetSessionStore();
  const result = await handleOfficeAgentTool(
    { request_id: 'req_tool_ambiguous', instruction: 'Tindak lanjuti', document: doc(AMBIGUOUS_DOCUMENT) },
    { scope: 'ops', principal_id: 'usr_nadia', org_id: 'org_kenari', plannerContext: PLANNER_CONTEXT, auditSink: () => undefined },
  );
  assert.equal(result.ok, true);
  assert.equal(result.ok === true ? result.data.status : null, 'needs_clarification');
  assert.equal(result.ok === true ? result.data.plan : 'x', null);
});
