'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

type AuditEvent = { event_id: string; type?: string; actor?: string; at?: string; reason_code?: string };
type Execution = { execution_id: string; result?: string; action_id?: string; executed_at?: string };

export default function MonitoringClient() {
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [execs, setExecs] = useState<Execution[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seenRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const [aRes, eRes] = await Promise.all([
        fetch('/api/v1/audit?limit=20'),
        fetch('/api/v1/executions?limit=20'),
      ]);
      if (!aRes.ok || !eRes.ok) {
        throw new Error(`audit ${aRes.status}, executions ${eRes.status}`);
      }
      const aJson = await aRes.json();
      const eJson = await eRes.json();
      const events: AuditEvent[] = aJson.items ?? aJson ?? [];
      const execList: Execution[] = eJson.items ?? eJson ?? [];
      let added = 0;
      const seen = seenRef.current;
      const hadSeen = seen.size > 0;
      const nextSeen = new Set(seen);
      for (const ev of events) {
        if (!seen.has(ev.event_id)) {
          if (hadSeen) added++;
          nextSeen.add(ev.event_id);
        }
      }
      seenRef.current = nextSeen;
      setAudit(events);
      setExecs(execList);
      if (added > 0) setNewCount((c) => c + added);
      setLastUpdated(new Date().toLocaleString('id-ID'));
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Gagal memuat data monitoring (${err.message}). Data terakhir tetap ditampilkan bila ada.`
          : 'Gagal memuat data monitoring. Data terakhir tetap ditampilkan bila ada.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  const empty = !loading && !error && audit.length === 0 && execs.length === 0;

  return (
    <div>
      {loading && <p role="status">Memuat data monitoring…</p>}
      {error && (
        <div className="banner banner--danger" role="alert">
          <span>{error}</span>{' '}
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => void load()}>
            Coba lagi
          </button>
          {lastUpdated && <div>Menampilkan data terakhir, diperbarui {lastUpdated}.</div>}
        </div>
      )}
      {!error && newCount > 0 && (
        <div className="banner">{newCount} event baru sejak terakhir dicek</div>
      )}
      {empty && (
        <div className="card card--pad" role="status">
          <p>Belum ada event audit atau eksekusi dalam 20 item terakhir.</p>
          <p>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => void load()}>
              Muat ulang
            </button>{' '}
            <Link href="/audit">Buka audit</Link>
          </p>
        </div>
      )}
      <div className="grid">
        <div className="card">
          <h2>Audit terbaru</h2>
          {audit.length === 0 ? (
            <p>{loading ? 'Memuat…' : 'Tidak ada event audit.'}</p>
          ) : (
            <table>
              <thead><tr><th>type</th><th>actor</th><th>at</th><th>reason_code</th></tr></thead>
              <tbody>
                {audit.map((e) => (
                  <tr key={e.event_id}><td>{e.type}</td><td>{e.actor}</td><td>{e.at}</td><td>{e.reason_code}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Eksekusi terbaru</h2>
          {execs.length === 0 ? (
            <p>{loading ? 'Memuat…' : 'Tidak ada eksekusi.'}</p>
          ) : (
            <table>
              <thead><tr><th>execution_id</th><th>result</th><th>action_id</th><th>executed_at</th></tr></thead>
              <tbody>
                {execs.map((e) => (
                  <tr key={e.execution_id}><td>{e.execution_id}</td><td>{e.result}</td><td>{e.action_id}</td><td>{e.executed_at}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {lastUpdated && <p>Terakhir diperbarui: {lastUpdated}</p>}
    </div>
  );
}
