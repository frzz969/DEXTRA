"""Approval: keputusan manusia yang mengikat tindakan spesifik.

Menyetujui sebuah plan menerbitkan mandate yang terikat pada action_id dan hash
parameter. Persetujuan yang tidak mengikat apa pun bukan persetujuan.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.session import get_db
from ...governance import approval as approval_service
from ...governance.approval import ApprovalChallengeError, PolicyDenied
from ...governance.mandate import MandateError
from ...models.governance import Approval, ApprovalChallenge, Mandate
from ...models.identity import Session as AuthSession
from ...models.office import OfficePlanRequest

router = APIRouter(tags=["approvals"])


class ApprovalRequest(BaseModel):
    plan_id: str
    action_id: str
    action_type: str
    params: dict = Field(default_factory=dict)
    plan_hash: str = ""
    #: approver_id TIDAK diterima dari klien: identitas approver adalah
    #: caller.principal_id dari sesi/token terverifikasi. Field lama di sini
    #: membuat audit mencatat klaim klien apa adanya.
    decision: str = Field(pattern="^(approved|rejected|revision)$")
    reason: str = ""
    ttl_minutes: int = Field(default=30, ge=1, le=1440)
    agent_id: str | None = None
    # Optional during phased rollout: absent preserves the legacy web UI path;
    # clients enforcing challenges send "<challenge_id>.<code>" (apc_<id>.<6 digits>).
    approval_token: str = ""


class ChallengeRequest(BaseModel):
    plan_id: str


def _server_plan_hash(plan_row) -> str:
    actions = json.loads(plan_row.actions_json or "[]")
    return hashlib.sha256(json.dumps(actions, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest(), actions


@router.get("/approvals")
def list_approvals(
    db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)
) -> dict:
    statement = scope_to_tenant(select(Approval), Approval, caller)
    rows = db.scalars(statement.order_by(Approval.decided_at.desc()).limit(200)).all()
    # Approval has no action columns; action_id/action_type come from the
    # linked Mandate row when one was issued (None for rejected/revision).
    mandate_ids = [a.mandate_id for a in rows if a.mandate_id]
    mandates = {}
    if mandate_ids:
        mandates = {
            m.id: m
            for m in db.scalars(select(Mandate).where(Mandate.id.in_(mandate_ids))).all()
        }
    return {
        "items": [
            {
                "id": a.id,
                "plan_id": a.plan_id,
                "action_id": mandates[a.mandate_id].action_id if a.mandate_id in mandates else None,
                "action_type": mandates[a.mandate_id].action_type if a.mandate_id in mandates else None,
                "approver_id": a.approver_id,
                "decision": a.decision,
                "status": a.decision,
                "reason": a.reason,
                "decided_at": a.decided_at.isoformat(),
                "created_at": a.created_at.isoformat() if a.created_at else None,
                "updated_at": a.updated_at.isoformat() if a.updated_at else None,
                "mandate_id": a.mandate_id,
            }
            for a in rows
        ],
        "note": "approver_id adalah principal terverifikasi dari sesi/token pemanggil.",
    }


@router.post("/approvals/challenges", status_code=201)
def create_challenge(
    payload: ChallengeRequest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("approve")),
) -> dict:
    tenant_id = require_tenant(caller)
    approver_id = caller.principal_id or ""
    plan_row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.tenant_id == tenant_id,
            OfficePlanRequest.plan_id == payload.plan_id,
        )
    )
    if plan_row is None:
        raise HTTPException(status_code=404, detail="Rencana tidak ditemukan.")
    server_hash, _actions = _server_plan_hash(plan_row)
    try:
        # Plaintext code leaves the server once, in this response; only its hash is stored.
        row, code = approval_service.create_approval_challenge(
            db, tenant_id=tenant_id, plan_id=plan_row.plan_id, plan_hash=server_hash,
            approver_id=approver_id, actor=approver_id, scope=caller.scope,
        )
    except MandateError as exc:
        db.commit()  # denied audit must survive; no mandate is issued on this path
        raise HTTPException(status_code=403, detail={"code": exc.code, "message": exc.message}) from exc
    db.commit()
    return {"challenge_id": row.id, "code": code, "expires_at": row.expires_at.isoformat()}


@router.post("/approvals", status_code=201)
def decide(
    payload: ApprovalRequest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("approve")),
) -> dict:
    tenant_id = require_tenant(caller)
    plan_row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.tenant_id == tenant_id,
            OfficePlanRequest.plan_id == payload.plan_id,
        )
    )
    if plan_row is None:
        raise HTTPException(status_code=404, detail="Rencana tidak ditemukan.")
    actions = json.loads(plan_row.actions_json or "[]")
    stored = next((a for a in actions if a.get("action_id") == payload.action_id), None)
    if stored is None:
        raise HTTPException(status_code=404, detail="Tindakan tidak ditemukan pada rencana ini.")
    if stored.get("action_type") != payload.action_type:
        raise HTTPException(status_code=409, detail={"code": "ACTION_TYPE_MISMATCH", "message": "action_type mismatch"})
    if (stored.get("params") or {}) != payload.params:
        raise HTTPException(status_code=409, detail={"code": "PARAMS_MISMATCH", "message": "params mismatch"})
    # plan_hash klien diabaikan; hash dihitung server dari actions tersimpan.
    server_hash, _actions = _server_plan_hash(plan_row)
    if payload.approval_token:
        try:
            approval_service.consume_approval_challenge(
                db, approval_token=payload.approval_token, tenant_id=tenant_id,
                plan_id=plan_row.plan_id, plan_hash=server_hash,
                approver_id=caller.principal_id or "",
                actor=caller.principal_id or "", scope=caller.scope,
            )
        except ApprovalChallengeError as exc:
            db.commit()  # denied audit must survive; no mandate is issued on this path
            status = 409 if exc.code in ("APPROVAL_CHALLENGE_EXPIRED", "APPROVAL_CHALLENGE_CONSUMED") else 403
            raise HTTPException(status_code=status, detail={"code": exc.code, "message": exc.message}) from exc
        # Commit consumption before mandate issuance: a later failure must not un-burn a used challenge.
        db.commit()
    else:
        if caller.auth_kind != "session":
            raise HTTPException(
                status_code=409,
                detail={"code": "APPROVAL_CHALLENGE_REQUIRED", "message": "approval_token wajib diisi untuk pemanggil non-sesi."},
            )
        # MFA step-up (S6): CallerContext carries no mfa_verified field
        # (only pending_mfa, which require_capability already rejects), so
        # the verified flag is read from the session row. A session approval
        # without a completed MFA step on this session must present an
        # approval challenge token; verified sessions keep the legacy rule.
        if payload.decision == "approved":
            session_row = db.get(AuthSession, caller.session_id) if caller.session_id else None
            if session_row is None or not session_row.mfa_verified:
                raise HTTPException(
                    status_code=409,
                    detail={"code": "APPROVAL_CHALLENGE_REQUIRED", "message": "approval_token wajib diisi: persetujuan sesi menuntut verifikasi MFA atau challenge."},
                )
        now = datetime.now(timezone.utc)
        pending = db.scalars(
            select(ApprovalChallenge).where(
                ApprovalChallenge.tenant_id == tenant_id,
                ApprovalChallenge.plan_id == plan_row.plan_id,
                ApprovalChallenge.approver_id == (caller.principal_id or ""),
                ApprovalChallenge.consumed_at.is_(None),
            )
        ).all()
        def _unexpired(row) -> bool:
            exp = row.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            return exp > now
        if any(_unexpired(row) for row in pending):
            raise HTTPException(
                status_code=409,
                detail={"code": "APPROVAL_CHALLENGE_REQUIRED", "message": "approval_token wajib diisi: challenge aktif untuk approver ini."},
            )
    request = approval_service.DecisionRequest(
        plan_id=plan_row.plan_id,
        action_id=stored["action_id"],
        action_type=stored["action_type"],
        params=stored.get("params") or {},
        plan_hash=server_hash,
        approver_id=caller.principal_id or "",
        decision=payload.decision,
        reason=payload.reason,
        ttl_minutes=payload.ttl_minutes,
        tenant_id=tenant_id,
        agent_id=payload.agent_id,
        findings=tuple(json.loads(plan_row.findings_json or "[]")),
    )
    try:
        approval, mandate = approval_service.record_decision(
            db, request, actor="dashboard", scope=caller.scope
        )
    except PolicyDenied as exc:
        db.commit()  # audit deny + evaluasi policy tidak boleh hilang oleh rollback
        raise HTTPException(status_code=409, detail={"code": exc.evaluation.reason_code, "message": exc.evaluation.detail}) from exc
    except MandateError as exc:
        if exc.code in ("AGENT_NOT_ACTIVE", "CAPABILITY_ESCALATION", "AGENT_NOT_FOUND", "AGENT_NOT_LINKED"):
            # Deny enforcement terjadi sebelum Approval dibuat; commit
            # agar audit deny + evaluasi policy tidak hilang.
            db.commit()
        else:
            db.rollback()
        raise HTTPException(
            status_code=409, detail={"code": exc.code, "message": exc.message}
        ) from exc

    db.commit()
    return {
        "id": approval.id,
        "decision": approval.decision,
        "mandate_id": mandate.id if mandate else None,
    }
