"use client";

import Link from "next/link";

/** Layar galat bersama untuk error.tsx segmen (app) dan akar. */
export default function ErrorFallback({ reset }: { reset: () => void }) {
  return (
    <div className="card card--pad" role="alert" style={{ maxWidth: 560, margin: "var(--s-6) auto" }}>
      <h1 style={{ fontSize: 20, marginBottom: "var(--s-2)" }}>Halaman tidak dapat dimuat</h1>
      <p className="muted" style={{ marginBottom: "var(--s-4)" }}>
        Terjadi kesalahan saat memuat halaman ini. Data lain tidak berubah. Coba muat ulang, atau kembali ke overview.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn btn--primary" style={{ minHeight: 44 }} onClick={reset}>
          <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
          Muat ulang
        </button>
        <Link className="btn btn--secondary" href="/overview" style={{ minHeight: 44 }}>
          <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          Kembali ke overview
        </Link>
      </div>
    </div>
  );
}
