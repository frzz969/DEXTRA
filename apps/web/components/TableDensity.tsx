"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/* Kontrol kerapatan tabel: hanya mengganti kelas DS .table--compact /
 * .table--comfortable pada tabel di dalamnya. Pilihan disimpan di
 * localStorage; tanpa pilihan tersimpan, kelas bawaan server dibiarkan
 * apa adanya supaya tampilan awal halaman tidak berubah. */
const STORAGE_KEY = "dextra_table_density";

type Density = "comfortable" | "compact";

export function TableDensity({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [density, setDensity] = useState<Density>("compact");
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "comfortable" || saved === "compact") {
        setDensity(saved);
        setApplied(true);
      }
    } catch { /* penyimpanan tidak tersedia */ }
  }, []);

  useEffect(() => {
    if (!applied) return;
    ref.current?.querySelectorAll("table").forEach((table) => {
      table.classList.remove("table--compact", "table--comfortable");
      table.classList.add(density === "comfortable" ? "table--comfortable" : "table--compact");
    });
  }, [density, applied]);

  const choose = (next: Density) => {
    setDensity(next);
    setApplied(true);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* abaikan */ }
  };

  return (
    <div ref={ref} style={{ display: "grid", gap: "var(--s-2)" }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <div className="segmented" role="group" aria-label="Kerapatan tabel">
          <button
            type="button"
            aria-pressed={density === "comfortable"}
            className={density === "comfortable" ? "is-active" : undefined}
            onClick={() => choose("comfortable")}
          >
            Nyaman
          </button>
          <button
            type="button"
            aria-pressed={density === "compact"}
            className={density === "compact" ? "is-active" : undefined}
            onClick={() => choose("compact")}
          >
            Kompak
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}
