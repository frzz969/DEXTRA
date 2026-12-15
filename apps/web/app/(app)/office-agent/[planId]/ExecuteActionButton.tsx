"use client";

/**
 * Eksekusi satu tindakan memakai mandat yang terbit untuk tindakan itu.
 *
 * Mandat hanya bisa dijalankan lewat POST /executions dengan mandate_id
 * (pola yang sama dengan executeMandate di mandates/actions.ts). Komponen
 * ini hanya menerima mandateId yang benar-benar ada pada respons API
 * (getMandatesForPlan di lib/api.ts). Bila mandat tidak tersedia atau tidak
 * dapat dipakai, tombol dirender disabled dengan alasan yang terlihat,
 * bukan tombol mati tanpa keterangan dan bukan mandate_id karangan.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { executeMandate } from "../../mandates/actions";

const ctrl = { minHeight: 44 } as const;

export default function ExecuteActionButton({
  mandateId,
  actionId,
  actionType,
  params,
  disabledReason
}: {
  mandateId: string | null;
  actionId: string;
  actionType: string;
  params: Record<string, unknown>;
  disabledReason: string | null;
}) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const reasonId = `execute-reason-${actionId}`;

  if (done) {
    return (
      <span role="status" className="cell-sub">
        dieksekusi: <span className="mono">{done}</span> ·{" "}
        <Link href="/executions">lihat eksekusi</Link>
      </span>
    );
  }

  if (disabledReason || !mandateId) {
    const reason =
      disabledReason ??
      "Mandat untuk tindakan ini tidak tersedia dari API, jadi eksekusi belum bisa dimulai.";
    return (
      <div className="stack" style={{ gap: 6 }}>
        <span>
          <button
            type="button"
            className="btn btn--secondary"
            style={ctrl}
            disabled
            aria-describedby={reasonId}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              play_arrow
            </span>
            Eksekusi
          </button>
        </span>
        <p className="field__hint" id={reasonId} style={{ margin: 0 }}>
          {reason}
        </p>
      </div>
    );
  }

  if (!confirm) {
    return (
      <button
        type="button"
        className="btn btn--primary"
        style={ctrl}
        onClick={() => setConfirm(true)}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          play_arrow
        </span>
        Eksekusi dengan mandat ini
      </button>
    );
  }

  return (
    <form
      className="field"
      style={{ margin: 0, minWidth: 220 }}
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await executeMandate({
            mandate_id: mandateId,
            action_id: actionId,
            action_type: actionType,
            params
          });
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setDone(result.execution_id);
          router.refresh();
        });
      }}
    >
      <p className="field__hint" style={{ margin: 0 }}>
        Jalankan <span className="mono">{actionType}</span> dengan mandat ini? Mandat
        sekali pakai.
      </p>
      {error ? (
        <span className="field__error" role="alert">
          <span className="material-symbols-outlined" aria-hidden="true">
            error
          </span>
          {error}
        </span>
      ) : null}
      <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
        <button
          type="submit"
          className="btn btn--primary"
          style={ctrl}
          disabled={pending}
          aria-busy={pending}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            play_arrow
          </span>
          {pending ? "Mengeksekusi…" : "Konfirmasi eksekusi"}
        </button>
        <button
          type="button"
          className="btn btn--secondary"
          style={ctrl}
          onClick={() => setConfirm(false)}
          disabled={pending}
        >
          Batal
        </button>
      </div>
    </form>
  );
}
