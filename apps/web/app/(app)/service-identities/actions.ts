"use server";

import { revokeServiceAccount } from "@/lib/api";

export type RevokeResult = { ok: true; tokens_revoked: number } | { ok: false; error: string; status?: number };

export async function revokeServiceAccountAction(input: { id: string; reason: string }): Promise<RevokeResult> {
  const id = input.id.trim();
  if (!id) return { ok: false, error: "ID service account wajib diisi." };
  const result = await revokeServiceAccount(id, input.reason.trim().slice(0, 200) || "revoked_by_user");
  if (!result.ok) return { ok: false, error: result.error, status: result.status };
  const data: unknown = result.data;
  if (!data || typeof data !== "object") {
    return { ok: false, error: "Respons server tidak dikenal. Periksa kembali sebelum mengirim ulang." };
  }
  const row = data as Record<string, unknown>;
  if (typeof row.tokens_revoked !== "number" || !Number.isInteger(row.tokens_revoked) || row.tokens_revoked < 0) {
    return { ok: false, error: "Respons server tidak dikenal. Periksa kembali sebelum mengirim ulang." };
  }
  return { ok: true, tokens_revoked: row.tokens_revoked };
}
