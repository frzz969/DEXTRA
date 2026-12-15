/*
 * Benchmark komputasi hash audit kanonis (packages/audit-export), murni CPU.
 *
 * Cakupan baru: script ini dulu mengukur jalur baca store lama lewat
 * handleTool('get_audit_log') dengan DEXTRA_DATA_DIR. Store itu sudah pensiun
 * (AGENTS.md §2/§5: satu sumber kebenaran = SQLAlchemy/PostgreSQL lewat
 * gateway FastAPI), jadi jalur baca itu tidak lagi mencerminkan sistem.
 * Yang diukur sekarang hanya biaya canonicalAuditPayload + auditHash per
 * event dan per rantai — tanpa filesystem, tanpa store, tanpa handler.
 * Membaca audit log nyata tetap lewat backend (GET /api/v1/audit-events).
 */
const { auditHash, canonicalAuditPayload } = await import(
  '../packages/audit-export/src/canonical.ts'
);

function buildEvents(n) {
  const events = [];
  let prev = null;
  for (let i = 0; i < n; i += 1) {
    const base = {
      event_id: `evt_bench_${i}`,
      at: new Date(1700000000000 + i * 1000).toISOString(),
      type: 'action_executed',
      actor: 'executor',
      plan_id: `plan_bench_${i % 500}`,
      mandate_id: `mandate_bench_${i % 500}`,
      detail: { index: String(i), note: 'baris audit sintetis untuk mengukur biaya hash kanonis' },
    };
    const hash = auditHash(base, prev);
    events.push({ base, prev, hash });
    prev = hash;
  }
  return events;
}

for (const n of [1000, 5000, 20000]) {
  const events = buildEvents(n);

  const t0 = performance.now();
  let payloadBytes = 0;
  for (const { base, prev } of events) {
    payloadBytes += Buffer.byteLength(canonicalAuditPayload(base, prev));
  }
  const t1 = performance.now();

  let head = null;
  for (const { base, prev } of events) {
    head = auditHash(base, prev);
  }
  const t2 = performance.now();

  const mb = (payloadBytes / 1024 / 1024).toFixed(1);
  console.log(
    `n=${String(n).padStart(5)}  payload ${mb.padStart(5)} MB  ` +
    `kanonis ${(t1 - t0).toFixed(0).padStart(5)} ms  ` +
    `hash-rantai ${(t2 - t1).toFixed(0).padStart(5)} ms  head=${head}`,
  );
}
