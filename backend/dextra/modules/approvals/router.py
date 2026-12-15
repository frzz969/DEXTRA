"""Approval: keputusan manusia yang mengikat tindakan spesifik.

Menyetujui sebuah plan menerbitkan mandate yang terikat pada action_id dan hash
parameter. Persetujuan yang tidak mengikat apa pun bukan persetujuan.
"""
from __future__ import annotations

import hashlib
import json

from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.session import get_db
from ...governance import approval as approval_service
from ...governance.approval import PolicyDenied
from ...governance.mandate import MandateError
from ...models.governance import Approval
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
    ttl_minutes: int = 30


@router.get("/approvals")
def list_approvals(
    db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)
) -> dict:
    statement = scope_to_tenant(select(Approval), Approval, caller)
    rows = db.scalars(statement.order_by(Approval.decided_at.desc()).limit(200)).all()
    return {
        "items": [
            {
                "id": a.id,
                "plan_id": a.plan_id,
                "approver_id": a.approver_id,
                "decision": a.decision,
                "reason": a.reason,
                "decided_at": a.decided_at.isoformat(),
                "mandate_id": a.mandate_id,
            }
            for a in rows
        ],
        "note": "approver_id adalah principal terverifikasi dari sesi/token pemanggil.",
    }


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
    server_hash = hashlib.sha256(json.dumps(actions, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()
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
