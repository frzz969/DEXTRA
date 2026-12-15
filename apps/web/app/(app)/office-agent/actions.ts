"use server";

import { apiWrite, createOfficePlan, type OfficePlan } from "@/lib/api";

export type CreatePlanResult =
  | { ok: true; plan_id: string; request_id: string; status: string }
  | { ok: false; error: string; status?: number };

const ACTION_TYPES = ["send_email", "create_calendar_event", "create_task", "create_meeting_note"];

/* Zona waktu Indonesia yang boleh dikirim pemakai. Nilai yang disimpan
 * adalah nama IANA, bukan singkatan WIB/WITA/WIT, supaya terbaca tanpa
 * tabel singkatan tambahan di tempat lain. */
const TIMEZONES = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"];

export async function createOfficePlanAction(input: {
  request_id: string;
  plan_id: string;
  source_title: string;
  intake_text: string;
  action_id: string;
  action_type: string;
  target: string;
  subject: string;
  start: string;
  /* Opsional di server: formulir Office Agent mewajibkannya sebelum kirim,
   * tetapi pemanggil lain (RequestIntakeForm di /requests) belum mengirim
   * zona waktu. Bila dikirim, nilainya wajib salah satu TIMEZONES. */
  timezone?: string;
  /* Opsional: /requests mengirim rencana tanpa memilih worker. */
  worker_slug?: string;
  worker_name?: string;
  worker_type?: string;
}): Promise<CreatePlanResult> {
  const request_id = input.request_id.trim();
  const plan_id = input.plan_id.trim();
  const action_id = input.action_id.trim();
  const action_type = input.action_type.trim();
  const intake_text = input.intake_text.trim();

  if (request_id.length < 4 || request_id.length > 96) return { ok: false, error: "Request ID wajib 4–96 karakter." };
  if (!plan_id || plan_id.length > 96) return { ok: false, error: "Plan ID wajib diisi (maks 96 karakter)." };
  if (!/^[a-zA-Z0-9._-]+$/.test(action_id)) return { ok: false, error: "Action ID hanya boleh huruf, angka, titik, garis bawah, atau strip." };
  if (!ACTION_TYPES.includes(action_type)) return { ok: false, error: "Tipe tindakan tidak dikenal." };
  if (intake_text.length < 20) return { ok: false, error: "Teks permintaan minimal 20 karakter." };
  if (intake_text.length > 8000) return { ok: false, error: "Teks permintaan maksimal 8000 karakter." };
  const timezone = (input.timezone ?? "").trim();
  if (timezone && !TIMEZONES.includes(timezone)) {
    return { ok: false, error: "Zona waktu tidak dikenal. Pilih WIB, WITA, atau WIT." };
  }

  let params: Record<string, unknown>;
  if (action_type === "send_email") {
    const to = input.target.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: false, error: "Email tujuan tidak valid." };
    if (!input.subject.trim()) return { ok: false, error: "Subjek email wajib diisi." };
    params = { to, subject: input.subject.trim(), body: intake_text };
  } else if (action_type === "create_calendar_event") {
    if (!input.subject.trim()) return { ok: false, error: "Judul acara wajib diisi." };
    if (!input.start) return { ok: false, error: "Waktu mulai wajib diisi." };
    params = { title: input.subject.trim(), start: input.start };
  } else if (action_type === "create_task") {
    if (!input.subject.trim()) return { ok: false, error: "Judul tugas wajib diisi." };
    params = { title: input.subject.trim(), detail: intake_text };
  } else {
    if (!input.subject.trim()) return { ok: false, error: "Judul notulen wajib diisi." };
    params = { title: input.subject.trim(), content: intake_text };
  }

  /* `params` tindakan adalah dict bebas di backend (OfficePlanPayload) dan
   * halaman detail sudah membaca params.timezone untuk baris jadwal,
   * jadi zona waktu yang dipilih dikirim di sini untuk semua tipe tindakan.
   * Tanpa pilihan (pemanggil lama) kunci ini tidak ditambahkan sama sekali,
   * bukan diisi zona waktu bawaan. */
  if (timezone) params.timezone = timezone;

  const source: Record<string, unknown> = {
    kind: "web_intake",
    title: input.source_title.trim() || "Permintaan web"
  };
  // `source` bebas di backend. Worker hanya dicatat kalau benar-benar dipilih,
  // tanpa mengisi nilai default saat formulir dipakai tanpa pilihan.
  const worker_slug = (input.worker_slug ?? "").trim();
  if (worker_slug) {
    source.worker = {
      slug: worker_slug,
      name: (input.worker_name ?? "").trim(),
      type: (input.worker_type ?? "").trim()
    };
  }

  const result = await createOfficePlan({
    request_id,
    plan_id,
    source,
    document: { text: intake_text, chars: intake_text.length },
    actions: [{ action_id, action_type, params, source_ref: { origin: "web_intake" } }],
    findings: [],
    validation: { origin: "web_intake" },
  });
  if (!result.ok) return { ok: false, error: result.error, status: result.status };
  const plan = result.data as OfficePlan;
  return { ok: true, plan_id: plan.plan_id, request_id: plan.request_id, status: plan.status };
}

/* ---- Intake teks bebas (POST /office-agent/intake + clarify) ---- */

export type IntakeQuestion = { field: string; question: string };

/* Bentuk _serialize_intake di backend/dextra/modules/office_agent/router.py.
 * plan_id nullable: terisi hanya setelah state menjadi planned. */
export type OfficeIntake = {
  id: string;
  request_id: string;
  intent: string;
  state: string;
  fields: Record<string, string>;
  questions: IntakeQuestion[];
  plan_id: string | null;
  provider: string;
};

export type IntakeResult =
  | { ok: true; intake: OfficeIntake }
  | { ok: false; error: string; status?: number; field?: string };

function parseIntake(data: unknown): OfficeIntake | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  if (
    typeof row.id !== "string" ||
    typeof row.request_id !== "string" ||
    typeof row.intent !== "string" ||
    typeof row.state !== "string" ||
    typeof row.provider !== "string" ||
    !(typeof row.plan_id === "string" || row.plan_id === null) ||
    !row.fields ||
    typeof row.fields !== "object" ||
    Array.isArray(row.fields) ||
    !Array.isArray(row.questions)
  ) {
    return null;
  }
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(row.fields)) {
    if (typeof value !== "string") return null;
    fields[key] = value;
  }
  const questions: IntakeQuestion[] = [];
  for (const item of row.questions) {
    if (!item || typeof item !== "object") return null;
    const q = item as Record<string, unknown>;
    if (typeof q.field !== "string" || typeof q.question !== "string") return null;
    questions.push({ field: q.field, question: q.question });
  }
  return {
    id: row.id,
    request_id: row.request_id,
    intent: row.intent,
    state: row.state,
    fields,
    questions,
    plan_id: row.plan_id,
    provider: row.provider,
  };
}

async function intakeCall(path: string, body: unknown): Promise<IntakeResult> {
  const result = await apiWrite<unknown>("POST", path, body);
  if (!result.ok) return { ok: false, error: result.error, status: result.status };
  const intake = parseIntake(result.data);
  if (!intake) return { ok: false, error: "Respons server tidak dikenal. Periksa kembali sebelum mengirim ulang." };
  return { ok: true, intake };
}

export async function submitOfficeIntakeAction(input: {
  request_id: string;
  text: string;
  timezone: string;
}): Promise<IntakeResult> {
  const request_id = input.request_id.trim();
  const text = input.text.trim();
  const timezone = input.timezone.trim();
  if (request_id.length < 4 || request_id.length > 96) {
    return { ok: false, error: "Request ID wajib 4 sampai 96 karakter." };
  }
  if (!text) return { ok: false, error: "Teks permintaan wajib diisi." };
  if (text.length > 4000) return { ok: false, error: "Teks permintaan maksimal 4000 karakter." };
  /* Backend menolak zona waktu di luar allowlist dengan 422 INVALID_TIMEZONE.
   * Pemeriksaan yang sama di sini supaya penolakan tampil sebagai error pada
   * field zona waktu, bukan sebagai pesan umum. Penegakan tetap di server. */
  if (!TIMEZONES.includes(timezone)) {
    return { ok: false, error: "Zona waktu tidak dikenal. Pilih WIB, WITA, atau WIT.", field: "timezone" };
  }
  /* Zona waktu hanya lewat context.timezone, sesuai kontrak intake. */
  return intakeCall("/office-agent/intake", { request_id, text, context: { timezone } });
}

export async function clarifyOfficeIntakeAction(input: {
  intake_id: string;
  answers: Record<string, string>;
}): Promise<IntakeResult> {
  const intake_id = input.intake_id.trim();
  if (!intake_id) return { ok: false, error: "Intake wajib dipilih dulu." };
  const answers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.answers)) {
    const trimmed = value.trim();
    if (key.trim() && trimmed) answers[key.trim()] = trimmed;
  }
  if (Object.keys(answers).length === 0) {
    return { ok: false, error: "Isi jawaban dulu sebelum mengirim." };
  }
  return intakeCall(`/office-agent/intake/${encodeURIComponent(intake_id)}/clarify`, { answers });
}

export type ApproveActionResult =
  | { ok: true; approval_id: string; mandate_id: string | null; decision: string }
  | { ok: false; error: string; status?: number };

export async function approveOfficeAction(input: {
  plan_id: string;
  action_id: string;
  decision: "approved" | "rejected";
  reason?: string;
  ttl_minutes?: number;
}): Promise<ApproveActionResult> {
  const { plan_id, action_id, decision, reason = "", ttl_minutes = 30 } = input;
  if (!plan_id || !action_id) return { ok: false, error: "plan_id dan action_id wajib diisi." };
  const path = `/office-agent/plans/${encodeURIComponent(plan_id)}/actions/${encodeURIComponent(action_id)}/approve`;
  const result = await apiWrite<{ approval_id?: string; mandate_id?: string | null; decision?: string }>(
    "POST",
    path,
    { reason, ttl_minutes, decision }
  );
  if (!result.ok) return { ok: false, error: result.error, status: result.status };
  return {
    ok: true,
    approval_id: result.data?.approval_id ?? "",
    mandate_id: result.data?.mandate_id ?? null,
    decision: result.data?.decision ?? decision
  };
}
