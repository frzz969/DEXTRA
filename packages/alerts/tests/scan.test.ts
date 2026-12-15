import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ActionResultSchema,
  type ActionResult,
  type AuditEvent,
} from '../../contracts/src/index.ts';
import { FakeTransport } from '../src/transport.ts';
import { scanAndDispatch } from '../src/scan.ts';

const NOW = new Date('2026-11-03T12:00:00.000Z');

function failedExecution(id: string): ActionResult {
  return ActionResultSchema.parse({
    execution_id: id,
    mandate_id: 'mandate_1',
    action_id: 'action_send_email',
    execution_key: `key-${id}`,
    result: 'failed',
    reason_code: 'EXECUTOR_FAILURE',
    executed_at: new Date(NOW.getTime() - 5 * 60 * 1000).toISOString(),
    evidence: {},
  });
}

const empty = { executions: [], mandates: [], approvals: [], audit: [], plans: [] } as const;

describe('pemindaian dan pengiriman', () => {
  test('tanpa masalah: nol terdeteksi, tidak ada yang dikirim', async () => {
    const transport = new FakeTransport();
    const result = await scanAndDispatch({
      transport,
      chatId: '1',
      now: NOW,
      load: async () => ({ ...empty }),
      audit: async () => {},
      sleep: async () => {},
    });

    assert.equal(result.detected, 0);
    assert.equal(result.accepted, 0);
    assert.equal(transport.sent.length, 0);
  });

  test('satu kegagalan: satu alert terkirim dan tercatat di audit', async () => {
    const transport = new FakeTransport();
    const events: AuditEvent[] = [];

    const result = await scanAndDispatch({
      transport,
      chatId: '1',
      now: NOW,
      load: async () => ({ ...empty, executions: [failedExecution('exec_1')] }),
      audit: async (event) => {
        events.push(event);
      },
      sleep: async () => {},
    });

    assert.equal(result.detected, 1);
    assert.equal(result.accepted, 1);
    assert.equal(transport.sent.length, 1);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.type, 'alert_dispatched');
    assert.ok(transport.sent[0]!.text.includes('execution_failed'));
  });

  test('pemindaian kedua atas data yang sama: terkirim lagi (gap alert_deliveries)', async () => {
    /* DEBT: tanpa persistensi delivery, suppression lintas-scan tidak ada. */
    const load = async () => ({ ...empty, executions: [failedExecution('exec_1')] });
    const audit = async () => {};

    const first = await scanAndDispatch({ transport: new FakeTransport(), chatId: '1', now: NOW, load, audit, sleep: async () => {} });
    const second = await scanAndDispatch({ transport: new FakeTransport(), chatId: '1', now: NOW, load, audit, sleep: async () => {} });

    assert.equal(first.accepted, 1);
    assert.equal(second.detected, 1, 'fakta yang sama masih terdeteksi');
    assert.equal(second.accepted, 1, 'belum ada alert_deliveries: terkirim lagi');
    assert.equal(second.suppressed, 0);
  });

  test('satu alert yang gagal tidak menghentikan alert berikutnya', async () => {
    const transport = new FakeTransport([
      { ok: false, status: 401, error: 'unauthorized' },
      { ok: true, status: 200 },
    ]);

    const result = await scanAndDispatch({
      transport,
      chatId: '1',
      now: NOW,
      load: async () => ({
        ...empty,
        executions: [failedExecution('exec_1')],
        /* Jenis berbeda supaya kunci dedupe-nya berbeda: yang diuji di sini
           adalah kegagalan satu pengiriman, bukan penyatuan alert. */
        audit: [
          {
            event_id: 'evt_block' as AuditEvent['event_id'],
            at: new Date(NOW.getTime() - 60 * 1000).toISOString(),
            type: 'action_blocked',
            actor: 'executor',
            detail: { reason: 'mandate_rejected' },
          },
        ],
      }),
      audit: async () => {},
      sleep: async () => {},
    });

    assert.equal(result.detected, 2);
    assert.equal(result.failed, 1);
    assert.equal(result.accepted, 1);
    assert.equal(transport.sent.length, 2, 'alert kedua tetap dicoba');
  });

  test('hasil pemindaian melaporkan provider apa adanya', async () => {
    const fake = await scanAndDispatch({
      transport: new FakeTransport(),
      chatId: '1',
      now: NOW,
      load: async () => ({ ...empty }),
      audit: async () => {},
      sleep: async () => {},
    });
    assert.equal(fake.provider, 'fake', 'transport palsu tidak boleh tampak seperti telegram');
  });

  test('pemindaian produksi membaca backend via fetch stub dan mengirim', async () => {
    /* Tanpa `load`: jalur HTTP produksi, fetch diganti stub per path. */
    const prevToken = process.env.DEXTRA_OPS_TOKEN;
    process.env.DEXTRA_OPS_TOKEN = 'test-token';
    const seenPaths: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      const url = String(input);
      seenPaths.push(new URL(url).pathname);
      const body = url.includes('/executions')
        ? { items: [{
            id: 'exec_1', mandate_id: 'mandate_1', action_id: 'action_send_email',
            status: 'failed', finished_at: new Date(NOW.getTime() - 5 * 60 * 1000).toISOString(),
            started_at: null, result: null,
          }] }
        : { items: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const transport = new FakeTransport();
      const result = await scanAndDispatch({ transport, chatId: '1', now: NOW, fetchImpl, sleep: async () => {} });
      assert.equal(result.detected, 1, 'kegagalan backend terpetakan menjadi alert');
      assert.equal(result.accepted, 1);
      assert.equal(transport.sent.length, 1);
      assert.ok(seenPaths.some((p) => p.endsWith('/alerts/plans')), 'plans dibaca dari /alerts/plans');
    } finally {
      if (prevToken === undefined) delete process.env.DEXTRA_OPS_TOKEN;
      else process.env.DEXTRA_OPS_TOKEN = prevToken;
    }
  });
});
