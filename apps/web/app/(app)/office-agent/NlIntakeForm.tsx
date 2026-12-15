"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  clarifyOfficeIntakeAction,
  submitOfficeIntakeAction,
  type IntakeResult,
  type OfficeIntake,
} from "./actions";

/* Nilai yang dikirim adalah nama IANA, sama seperti PlanIntakeForm. Server
 * menerimanya hanya lewat context.timezone dan memvalidasi terhadap
 * allowlist yang sama. */
const TIMEZONES = [
  { value: "Asia/Jakarta", label: "WIB (Asia/Jakarta)" },
  { value: "Asia/Makassar", label: "WITA (Asia/Makassar)" },
  { value: "Asia/Jayapura", label: "WIT (Asia/Jayapura)" },
];

const FIELD_LABELS: Record<string, string> = {
  recipient: "Penerima email",
  subject: "Subjek email",
  body: "Isi pesan",
  title: "Judul",
  when: "Waktu",
  timezone: "Zona waktu",
};

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const ctrl = { minHeight: 44 } as const;

export default function NlIntakeForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState("");
  const [timezone, setTimezone] = useState("");
  const [touched, setTouched] = useState(false);
  const [intake, setIntake] = useState<OfficeIntake | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<IntakeResult | null>(null);

  const timezoneError =
    result && !result.ok && result.field === "timezone"
      ? result.error
      : touched && !timezone
        ? "Zona waktu wajib dipilih."
        : null;

  const applyResult = (out: IntakeResult) => {
    setResult(out);
    if (!out.ok) return;
    setIntake(out.intake);
    /* Jawaban yang sudah diketik tetap dipertahankan untuk pertanyaan yang
     * masih tersisa; jawaban baru dari server hanya mengisi yang kosong. */
    setAnswers((prev) => {
      const next: Record<string, string> = {};
      for (const q of out.intake.questions) {
        next[q.field] = prev[q.field] ?? out.intake.fields[q.field] ?? "";
      }
      return next;
    });
    if (out.intake.state === "planned") router.refresh();
  };

  const submitIntake = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    setResult(null);
    if (!text.trim() || !timezone) return;
    /* Satu pengiriman, satu request_id baru. Bila server menolak, teks dan
     * zona waktu tetap terisi supaya pengguna bisa mencoba lagi. */
    const requestId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : uid("req");
    startTransition(async () => {
      applyResult(await submitOfficeIntakeAction({ request_id: requestId, text, timezone }));
    });
  };

  const submitClarify = (event: React.FormEvent) => {
    event.preventDefault();
    setResult(null);
    if (!intake) return;
    startTransition(async () => {
      applyResult(await clarifyOfficeIntakeAction({ intake_id: intake.id, answers }));
    });
  };

  const reset = () => {
    setText("");
    setTimezone("");
    setTouched(false);
    setIntake(null);
    setAnswers({});
    setResult(null);
  };

  const clarifying = intake?.state === "needs_clarification";
  const planned = intake?.state === "planned" && intake.plan_id;
  const allAnswered =
    !!intake &&
    intake.questions.length > 0 &&
    intake.questions.every((q) => (answers[q.field] ?? "").trim().length > 0);

  return (
    <section className="card" aria-labelledby="nl-intake-heading" style={{ marginBottom: "var(--s-4)" }}>
      <div className="card__head">
        <div>
          <h2 id="nl-intake-heading" style={{ fontSize: 15, margin: 0 }}>Tulis permintaan dengan kata sendiri</h2>
          <p style={{ margin: "4px 0 0" }}>
            Ceritakan kebutuhan Anda dalam satu teks bebas. Server akan membaca maksudnya dan, bila ada yang kurang
            jelas, menanyakan sisanya sebelum rencana dibuat. Tidak ada rencana yang dibuat dari tebakan.
          </p>
        </div>
      </div>
      <div className="card__body" style={{ display: "grid", gap: "var(--s-4)" }}>
        <form onSubmit={submitIntake} noValidate>
          <div style={{ display: "grid", gap: "var(--s-4)" }}>
            <div className="field">
              <label className="field__label" htmlFor="nl-text">
                Teks permintaan <span className="req" aria-hidden="true">*</span>
              </label>
              <textarea
                className="textarea" id="nl-text" name="text" rows={4}
                style={{ minHeight: 44 }}
                value={text} onChange={(e) => setText(e.target.value)}
                placeholder="Contoh: Kirim email kepada budi@example.test, subject: Laporan mingguan, body: Berikut ringkasan minggu ini."
                maxLength={4000} required aria-describedby="nl-count"
              />
              <p className="field__hint" id="nl-count">{text.length} / 4000</p>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="nl-timezone">
                Zona waktu <span className="req" aria-hidden="true">*</span>
              </label>
              <select
                className="select" id="nl-timezone" name="timezone" style={ctrl}
                value={timezone} onChange={(e) => setTimezone(e.target.value)}
                required aria-invalid={timezoneError ? "true" : undefined}
                aria-describedby="nl-timezone-hint nl-timezone-err"
              >
                <option value="" disabled>Pilih zona waktu</option>
                {TIMEZONES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <p className="field__hint" id="nl-timezone-hint">Dipakai untuk membaca jadwal pada permintaan ini.</p>
              {timezoneError && (
                <p className="field__error" id="nl-timezone-err" role="alert">
                  <span className="material-symbols-outlined" aria-hidden="true">error</span>{timezoneError}
                </p>
              )}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="spacer" />
              <button
                type="submit" className="btn btn--primary" style={ctrl}
                disabled={pending || !text.trim() || !timezone} aria-busy={pending}
                aria-describedby="nl-submit-hint"
              >
                <span className="material-symbols-outlined" aria-hidden="true">{pending ? "hourglass_top" : "send"}</span>
                {pending ? "Mengirim…" : "Kirim permintaan"}
              </button>
            </div>
            <p className="field__hint" id="nl-submit-hint" style={{ margin: 0 }}>
              Tombol aktif setelah teks dan zona waktu terisi. Server memeriksa izin Anda sebelum membaca permintaan ini.
            </p>
          </div>
        </form>

        {result && !result.ok && result.field !== "timezone" && (
          <div className="banner banner--warning" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">error</span>
            <span>
              <strong>Server menolak kiriman.</strong> {result.error}
              {result.status ? ` (HTTP ${result.status})` : ""} Isi Anda tetap tersimpan di formulir ini.
            </span>
          </div>
        )}

        {clarifying && intake && (
          <form onSubmit={submitClarify} noValidate>
            <fieldset
              style={{ border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: "var(--s-4)", margin: 0 }}
            >
              <legend className="field__label" style={{ padding: "0 6px" }}>
                Perlu penjelasan tambahan sebelum rencana dibuat
              </legend>
              <div style={{ display: "grid", gap: "var(--s-4)" }}>
                {intake.questions.map((q) => (
                  <div className="field" key={q.field}>
                    <label className="field__label" htmlFor={`nl-clarify-${q.field}`}>
                      {FIELD_LABELS[q.field] ?? q.field} <span className="req" aria-hidden="true">*</span>
                    </label>
                    <p className="field__hint" style={{ margin: 0 }}>{q.question}</p>
                    <input
                      className="input" id={`nl-clarify-${q.field}`} style={ctrl}
                      type={q.field === "recipient" ? "email" : "text"}
                      inputMode={q.field === "recipient" ? "email" : undefined}
                      value={answers[q.field] ?? ""}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.field]: e.target.value }))}
                      autoComplete="off" required
                    />
                  </div>
                ))}
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="submit" className="btn btn--primary" style={ctrl}
                    disabled={pending || !allAnswered} aria-busy={pending}
                    aria-describedby="nl-clarify-hint"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">{pending ? "hourglass_top" : "send"}</span>
                    {pending ? "Mengirim…" : "Kirim jawaban"}
                  </button>
                </div>
                <p className="field__hint" id="nl-clarify-hint" style={{ margin: 0 }}>
                  {allAnswered
                    ? "Semua pertanyaan terisi. Jawaban dikirim ke server untuk dibuatkan rencana."
                    : "Tombol aktif setelah semua pertanyaan terisi. Pertanyaan yang belum terjawab tetap tampil di sini."}
                </p>
              </div>
            </fieldset>
          </form>
        )}

        {planned && intake?.plan_id && (
          <div className="banner" role="status" style={{ borderColor: "var(--success-600)" }}>
            <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
            <span>
              Rencana{" "}
              <Link href={`/office-agent/${encodeURIComponent(intake.plan_id)}`} className="mono">
                {intake.plan_id}
              </Link>{" "}
              sudah dibuat server. Buka halaman rencana untuk memeriksa tindakan sebelum Anda putuskan.
            </span>
          </div>
        )}

        {planned && (
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn--secondary" style={ctrl} onClick={reset}>
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              Buat permintaan baru
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
