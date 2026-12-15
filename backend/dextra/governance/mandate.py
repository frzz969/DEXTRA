"""Siklus mandate: penerbitan dan validasi ulang tepat sebelum eksekusi.

Aturan yang ditegakkan di sini, bukan di UI:
- mandate harus terikat pada satu action_id dan satu params_hash;
- mandate yang dicabut, kedaluwarsa, atau berstatus salah tidak bisa dipakai;
- nonce unik mencegah penerbitan ganda untuk approval yang sama.
"""
from __future__ import annotations

import hashlib
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models.governance import Approval, Mandate
from ..models.office import OfficePlanRequest


class MandateError(Exception):
    """Pelanggaran aturan mandate. `code` dipakai sebagai reason code di API."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def params_digest(params: dict) -> str:
    canonical = json.dumps(params, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class IssueRequest:
    plan_id: str
    approval_id: str
    action_id: str
    action_type: str
    params: dict
    plan_hash: str
    resource_scope: str = ""
    recipient_scope: str = ""
    agent_id: str | None = None
    ttl_minutes: int = 30
    #: Tenant pemilik mandate. Diwarisi dari approval, bukan dari klien.
    tenant_id: str | None = None


def derive_stored_action(
    db: Session, mandate: Mandate, *, action_id: str, tenant_id: str,
) -> tuple[str, dict]:
    """Ambil (action_type, params) dari plan tersimpan untuk mandate ini.

    Plan dicari dalam tenant pemanggil saja; mandate tenant lain tidak pernah
    cocok. Kegagalan di sini tegas (typed error), tidak pernah mengisi default:
    pemanggil wajib meneruskan error, bukan mengeksekusi params kosong.
    """
    row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.plan_id == mandate.plan_id,
            OfficePlanRequest.tenant_id == tenant_id,
        )
    )
    if row is None:
        raise MandateError("STORED_PLAN_NOT_FOUND", "Plan tersimpan untuk mandate ini tidak ditemukan.")
    try:
        actions = json.loads(row.actions_json or "[]")
    except (TypeError, ValueError) as exc:
        raise MandateError("STORED_PLAN_MALFORMED", "Plan tersimpan rusak.") from exc
    if not isinstance(actions, list):
        raise MandateError("STORED_PLAN_MALFORMED", "Plan tersimpan rusak.")
    action = next(
        (item for item in actions if isinstance(item, dict) and item.get("action_id") == action_id),
        None,
    )
    if action is None:
        raise MandateError("STORED_ACTION_NOT_FOUND", "Aksi tidak ditemukan pada plan tersimpan.")
    action_type = action.get("action_type")
    params = action.get("params") or {}
    if not isinstance(action_type, str) or not action_type or not isinstance(params, dict):
        raise MandateError("STORED_PLAN_MALFORMED", "Aksi tersimpan rusak.")
    return action_type, params


def assert_owner_can_execute(mandate: Mandate, principal_id: str | None) -> None:
    """Pemilik mandate mengeksekusi sendiri; baris lama tanpa pemilik tetap
    tunduk pada tenant+capability saja (perilaku lama, didokumentasikan)."""
    if mandate.owner_principal_id and mandate.owner_principal_id != principal_id:
        raise MandateError("MANDATE_OWNER_MISMATCH", "Mandate ini milik principal lain.")


def _plan_creator(db: Session, plan_id: str, tenant_id: str) -> str | None:
    # Pemilik mandate adalah pembuat plan tersimpan, bukan nilai dari klien.
    # Plan tanpa baris tersimpan (alur generik) tidak punya pemilik: NULL.
    row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.plan_id == plan_id,
            OfficePlanRequest.tenant_id == tenant_id,
        )
    )
    if row is None:
        return None
    return row.created_by_user_id or row.created_by_service_account_id


def issue(db: Session, request: IssueRequest, now: datetime | None = None) -> Mandate:
    approval = db.get(Approval, request.approval_id)
    if approval is None:
        raise MandateError("APPROVAL_NOT_FOUND", "Approval tidak ditemukan.")
    if not request.tenant_id:
        raise MandateError("TENANT_REQUIRED", "Tenant wajib diisi untuk menerbitkan mandate.")
    # Approval dan mandate harus berada di tenant yang sama. Approval tanpa
    # tenant (baris lama) tidak boleh menerbitkan mandate bertuan.
    if approval.tenant_id != request.tenant_id:
        raise MandateError(
            "APPROVAL_TENANT_MISMATCH",
            "Approval ini bukan milik tenant pemanggil.",
        )
    if approval.decision != "approved":
        raise MandateError(
            "APPROVAL_NOT_APPROVED",
            f"Approval berstatus {approval.decision}; mandate tidak boleh diterbitkan.",
        )
    if approval.plan_id != request.plan_id:
        raise MandateError(
            "APPROVAL_PLAN_MISMATCH",
            "Approval ini milik plan lain; persetujuan harus mengikat tindakan spesifik.",
        )
    existing = db.scalar(select(Mandate).where(Mandate.approval_id == request.approval_id))
    if existing is not None:
        raise MandateError(
            "MANDATE_ALREADY_ISSUED",
            f"Approval ini sudah menerbitkan mandate {existing.id}.",
        )

    moment = now or datetime.now(timezone.utc)
    mandate = Mandate(
        id=f"mnd_{secrets.token_hex(8)}",
        plan_id=request.plan_id,
        approval_id=request.approval_id,
        tenant_id=request.tenant_id,
        agent_id=request.agent_id,
        owner_principal_id=_plan_creator(db, request.plan_id, request.tenant_id),
        action_id=request.action_id,
        action_type=request.action_type,
        resource_scope=request.resource_scope,
        recipient_scope=request.recipient_scope,
        params_hash=params_digest(request.params),
        plan_hash=request.plan_hash,
        approver_id=approval.approver_id,
        nonce=secrets.token_hex(16),
        status="issued",
        issued_at=moment,
        expires_at=moment + timedelta(minutes=request.ttl_minutes),
    )
    db.add(mandate)
    db.flush()
    return mandate


def validate_for_execution(
    db: Session,
    *,
    mandate_id: str,
    action_id: str,
    params: dict,
    tenant_id: str | None = None,
    action_type: str | None = None,
    execution_id: str | None = None,
    now: datetime | None = None,
) -> Mandate:
    """Dipanggil tepat sebelum aksi dijalankan, bukan hanya saat approval.

    Nonce dikonsumsi di sini; pemanggil memeriksa idempotency key sebelumnya,
    jadi retry identik mengembalikan eksekusi lama tanpa validasi ulang.
    """
    if not tenant_id:
        raise MandateError("TENANT_REQUIRED", "Tenant wajib diisi untuk validasi mandate.")
    mandate = db.get(Mandate, mandate_id)
    if mandate is None or mandate.tenant_id != tenant_id:
        raise MandateError("MANDATE_NOT_FOUND", "Mandate tidak ditemukan.")
    if mandate.revoked_at is not None:
        raise MandateError("MANDATE_REVOKED", "Mandate sudah dicabut.")
    # Kecocokan aksi dan parameter diperiksa sebelum status/kedaluwarsa: kalau
    # parameter diubah, alasan yang benar adalah PARAMS_CHANGED, bukan "expired".
    # Alasan yang salah membuat orang menduga masalahnya di tempat yang keliru.
    if mandate.action_id != action_id:
        raise MandateError(
            "ACTION_NOT_IN_MANDATE",
            f"Mandate mengikat aksi {mandate.action_id}, bukan {action_id}.",
        )
    if action_type is not None and mandate.action_type != action_type:
        raise MandateError(
            "ACTION_TYPE_MISMATCH",
            f"Mandate mengikat action_type {mandate.action_type}, bukan {action_type}.",
        )
    if mandate.params_hash != params_digest(params):
        raise MandateError(
            "PARAMS_CHANGED",
            "Parameter aksi berubah sejak disetujui; mandate tidak berlaku.",
        )
    if mandate.nonce_used_at is not None:
        raise MandateError(
            "NONCE_ALREADY_USED",
            "Nonce mandate sudah dipakai; mandate tidak dapat dieksekusi lagi.",
        )
    if mandate.status in ("expired", "completed", "cancelled", "rejected"):
        raise MandateError("MANDATE_NOT_USABLE", f"Mandate berstatus {mandate.status}.")
    if not mandate.is_usable(now):
        raise MandateError("MANDATE_EXPIRED", "Mandate sudah kedaluwarsa.")
    mandate.nonce_used_at = now or datetime.now(timezone.utc)
    mandate.consumed_by_execution_id = execution_id
    db.flush()
    return mandate


def revoke(db: Session, mandate_id: str, reason: str, now: datetime | None = None) -> Mandate:
    mandate = db.get(Mandate, mandate_id)
    if mandate is None:
        raise MandateError("MANDATE_NOT_FOUND", "Mandate tidak ditemukan.")
    if mandate.revoked_at is not None:
        return mandate
    mandate.revoked_at = now or datetime.now(timezone.utc)
    mandate.status = "revoked"
    mandate.revoke_reason = reason
    db.flush()
    return mandate
