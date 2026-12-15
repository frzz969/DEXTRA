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
from ..models.workforce import (
    DELEGATION_CAPABILITY_ESCALATION,
    Agent,
    Delegation,
    delegation_active,
    effective_lifecycle_status,
)
from ..repositories import audit as audit_repo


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


#: action_type -> delegation capability that must be granted. Unmapped
#: action types fall back to requiring the action_type itself as capability.
ACTION_CAPABILITIES: dict[str, str] = {
    "send_email": "send",
    "send_message": "send",
    "create_calendar_event": "create",
    "create_task": "create_task",
    "task": "create_task",
}


def _capabilities_of(row) -> set[str]:
    raw = row.get("capabilities_json") if isinstance(row, dict) else getattr(row, "capabilities_json", None)
    if raw is None and isinstance(row, dict):
        raw = row.get("capabilities")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (TypeError, ValueError):
            return set()
    if isinstance(raw, (list, tuple, set)):
        return {str(c) for c in raw}
    return set()


def delegation_grants(delegations, action_type: str, now: datetime) -> bool:
    """True iff some active delegation grants the capability for ``action_type``.

    Legacy semantics: a child with NO delegation rows at all returns True --
    enforcement does not apply to direct (non-delegated) agents, so legacy
    flows are unaffected. Once any delegation row exists for the child, an
    active (not revoked/expired) grant carrying the mapped capability is
    required; expired/revoked grants never count.
    """
    rows = list(delegations or [])
    if not rows:
        return True
    required = ACTION_CAPABILITIES.get(action_type or "", action_type or "")
    return any(
        delegation_active(row, now) and required in _capabilities_of(row) for row in rows
    )


def _agent_value(agent, name: str):
    if isinstance(agent, dict):
        return agent.get(name)
    return getattr(agent, name, None)


def check_agent_enforcement(db: Session, *, agent, action_type: str, tenant_id: str, now: datetime) -> None:
    """DB-backed enforcement: effective lifecycle ACTIVE + delegation grant.

    Raises MandateError(AGENT_NOT_ACTIVE) or
    MandateError(CAPABILITY_ESCALATION). Legacy agents (stored lifecycle NULL)
    are effectively ACTIVE; agents with no delegation rows skip the grant
    check (see ``delegation_grants``).
    """
    if effective_lifecycle_status(_agent_value(agent, "lifecycle_status")) != "ACTIVE":
        raise MandateError("AGENT_NOT_ACTIVE", "Agen tidak berstatus ACTIVE efektif.")
    agent_id = _agent_value(agent, "id")
    rows = db.scalars(
        select(Delegation).where(
            Delegation.child_agent_id == agent_id,
            Delegation.tenant_id == tenant_id,
        )
    ).all()
    if rows and not delegation_grants(rows, action_type, now):
        raise MandateError(
            DELEGATION_CAPABILITY_ESCALATION,
            "Delegasi agen tidak memberikan capability untuk aksi ini.",
        )


def _plan_service_account_id(db: Session, plan_id: str, tenant_id: str) -> str | None:
    row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.plan_id == plan_id,
            OfficePlanRequest.tenant_id == tenant_id,
        )
    )
    if row is None:
        return None
    return row.created_by_service_account_id


def _resolve_enforcement_agent(db: Session, request: IssueRequest) -> Agent | None:
    """Agent for enforcement: plan-creator service account wins (server-side
    truth); explicit ``request.agent_id`` is the fallback."""
    service_account_id = _plan_service_account_id(db, request.plan_id, request.tenant_id or "")
    if service_account_id:
        agent = db.scalar(
            select(Agent).where(
                Agent.service_account_id == service_account_id,
                Agent.tenant_id == request.tenant_id,
            )
        )
        if agent is not None:
            return agent
    if request.agent_id:
        agent = db.scalar(
            select(Agent).where(
                Agent.id == request.agent_id,
                Agent.tenant_id == request.tenant_id,
            )
        )
        if agent is not None:
            return agent
    return None


def _audit_enforcement_denied(db: Session, *, code: str, actor: str, tenant_id: str,
                              plan_id: str, agent_id: str, action_type: str, mandate_id: str = "") -> None:
    audit_repo.append_event(
        db, event_type="agent_enforcement_denied", actor=actor or "system", scope="ops",
        action="check_agent_enforcement", resource=agent_id, decision="deny",
        plan_id=plan_id, mandate_id=mandate_id, tenant_id=tenant_id,
        detail={"code": code, "agent_id": agent_id, "action_type": action_type},
    )


def enforce_agent_for_plan(db: Session, *, plan_id: str, tenant_id: str,
                           action_type: str, actor: str = "",
                           now: datetime | None = None) -> None:
    """Early enforcement for record_decision, before the Approval row exists.

    Resolves the agent linked to the plan creator service account and
    applies the same lifecycle/delegation check as ``issue()``, with the
    deny audit appended. Running this before Approval insertion lets
    routers commit the deny audit without persisting a dangling
    approval. Unlinked plans (no creator service account / no agent)
    pass unchanged, matching ``issue()`` legacy semantics.
    """
    service_account_id = _plan_service_account_id(db, plan_id, tenant_id)
    if not service_account_id:
        return
    agent = db.scalar(
        select(Agent).where(
            Agent.service_account_id == service_account_id,
            Agent.tenant_id == tenant_id,
        )
    )
    if agent is None:
        return
    moment = now or datetime.now(timezone.utc)
    try:
        check_agent_enforcement(
            db, agent=agent, action_type=action_type,
            tenant_id=tenant_id, now=moment,
        )
    except MandateError as exc:
        _audit_enforcement_denied(
            db, code=exc.code,
            actor=_plan_creator(db, plan_id, tenant_id) or actor,
            tenant_id=tenant_id, plan_id=plan_id,
            agent_id=agent.id, action_type=action_type,
        )
        raise


def issue(db: Session, request: IssueRequest, now: datetime | None = None) -> Mandate:
    if not isinstance(request.ttl_minutes, int) or isinstance(request.ttl_minutes, bool) or not 1 <= request.ttl_minutes <= 1440:
        raise MandateError("TTL_OUT_OF_RANGE", "ttl_minutes harus antara 1 dan 1440.")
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
    # Fail closed (1d): an explicitly supplied agent_id must resolve to a
    # tenant agent. Silently accepting an unknown/cross-tenant id would let
    # a bogus mandate carry an unresolvable (unenforced) agent binding.
    if request.agent_id:
        explicit_agent = db.scalar(
            select(Agent).where(
                Agent.id == request.agent_id,
                Agent.tenant_id == request.tenant_id,
            )
        )
        if explicit_agent is None:
            _audit_enforcement_denied(
                db, code="AGENT_NOT_FOUND",
                actor=_plan_creator(db, request.plan_id, request.tenant_id) or approval.approver_id or "",
                tenant_id=request.tenant_id, plan_id=request.plan_id,
                agent_id=request.agent_id, action_type=request.action_type,
            )
            raise MandateError(
                "AGENT_NOT_FOUND",
                "Agen yang diminta tidak ditemukan pada tenant ini.",
            )
    # Delegation+lifecycle enforcement (S1/S2): a linked agent must be
    # effectively ACTIVE, and a delegated child needs an active grant for
    # this action_type. Unlinked/direct agents (legacy) skip the grant check.
    enforcement_agent = _resolve_enforcement_agent(db, request)
    if enforcement_agent is not None:
        try:
            check_agent_enforcement(
                db, agent=enforcement_agent, action_type=request.action_type,
                tenant_id=request.tenant_id, now=moment,
            )
        except MandateError as exc:
            _audit_enforcement_denied(
                db, code=exc.code, actor=_plan_creator(db, request.plan_id, request.tenant_id) or approval.approver_id or "",
                tenant_id=request.tenant_id, plan_id=request.plan_id,
                agent_id=enforcement_agent.id, action_type=request.action_type,
            )
            raise
    else:
        # Fail closed when the plan creator HAS a service account but it
        # resolves to no agent in this tenant and no explicit agent_id was
        # supplied: issuing then would skip lifecycle/delegation enforcement
        # entirely (agent_id NULL normal path). Legacy/session-created plans
        # (creator service account None) are unchanged.
        creator_sa_id = _plan_service_account_id(db, request.plan_id, request.tenant_id)
        if creator_sa_id and request.agent_id is None:
            _audit_enforcement_denied(
                db, code="AGENT_NOT_LINKED",
                actor=_plan_creator(db, request.plan_id, request.tenant_id) or approval.approver_id or "",
                tenant_id=request.tenant_id, plan_id=request.plan_id,
                agent_id=creator_sa_id, action_type=request.action_type,
            )
            raise MandateError(
                "AGENT_NOT_LINKED",
                "Service account pembuat plan tidak tertaut ke agen mana pun pada tenant ini.",
            )
    mandate = Mandate(
        id=f"mnd_{secrets.token_hex(8)}",
        plan_id=request.plan_id,
        approval_id=request.approval_id,
        tenant_id=request.tenant_id,
        agent_id=enforcement_agent.id if enforcement_agent is not None else request.agent_id,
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
    # Re-check agent lifecycle/delegation at execution time (agent suspended
    # or delegation revoked after issuance must fail here). Legacy mandates
    # without agent_id are unaffected.
    if mandate.agent_id:
        agent = db.scalar(
            select(Agent).where(Agent.id == mandate.agent_id, Agent.tenant_id == tenant_id)
        )
        if agent is None:
            # Fail closed (1d): mandate names an agent that no longer exists
            # in this tenant (or was always bogus/cross-tenant); never skip.
            _audit_enforcement_denied(
                db, code="AGENT_NOT_FOUND",
                actor=mandate.owner_principal_id or mandate.agent_id,
                tenant_id=tenant_id, plan_id=mandate.plan_id,
                agent_id=mandate.agent_id, action_type=mandate.action_type,
                mandate_id=mandate.id,
            )
            raise MandateError(
                "AGENT_NOT_FOUND",
                "Agen pada mandate tidak ditemukan pada tenant ini.",
            )
        try:
            check_agent_enforcement(
                db, agent=agent, action_type=mandate.action_type,
                tenant_id=tenant_id, now=now or datetime.now(timezone.utc),
            )
        except MandateError as exc:
            _audit_enforcement_denied(
                db, code=exc.code, actor=mandate.owner_principal_id or agent.id,
                tenant_id=tenant_id, plan_id=mandate.plan_id,
                agent_id=agent.id, action_type=mandate.action_type,
                mandate_id=mandate.id,
            )
            raise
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
