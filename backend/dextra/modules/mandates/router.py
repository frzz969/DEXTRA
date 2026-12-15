"""Mandate: daftar, detail, dan pencabutan."""
from __future__ import annotations

from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ...core.authz import assert_tenant_access, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.session import get_db
from ...governance import mandate as mandate_service
from ...governance.mandate import MandateError
from ...models.governance import Mandate
from ...repositories import audit as audit_repo

router = APIRouter(tags=["mandates"])


class RevokeRequest(BaseModel):
    reason: str


def _serialize(m: Mandate) -> dict:
    return {
        "id": m.id,
        "plan_id": m.plan_id,
        "approval_id": m.approval_id,
        "action_id": m.action_id,
        "action_type": m.action_type,
        "resource_scope": m.resource_scope,
        "recipient_scope": m.recipient_scope,
        "params_hash": m.params_hash,
        "approver_id": m.approver_id,
        "owner_principal_id": m.owner_principal_id,
        "status": m.status,
        "issued_at": m.issued_at.isoformat(),
        "expires_at": m.expires_at.isoformat(),
        "revoked_at": m.revoked_at.isoformat() if m.revoked_at else None,
        "agent_id": m.agent_id,
        "plan_hash": m.plan_hash,
        "revoke_reason": m.revoke_reason,
        "created_at": m.created_at.isoformat() if m.created_at else None,
        "updated_at": m.updated_at.isoformat() if m.updated_at else None,
        "usable": m.is_usable(),
    }


@router.get("/mandates")
def list_mandates(
    status: str | None = None,
    q: str | None = None,
    mandate_id: str | None = None,
    action_id: str | None = None,
    limit: int = 200,
    offset: int = 0,
    db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)
) -> dict:
    statement = scope_to_tenant(select(Mandate), Mandate, caller)
    if status:
        statement = statement.where(Mandate.status == status)
    if mandate_id:
        statement = statement.where(Mandate.id == mandate_id)
    if action_id:
        statement = statement.where(Mandate.action_id == action_id)
    if q:
        pattern = q.lower()
        statement = statement.where(
            or_(
                func.lower(Mandate.id).contains(pattern),
                func.lower(Mandate.plan_id).contains(pattern),
                func.lower(Mandate.action_id).contains(pattern),
                func.lower(Mandate.action_type).contains(pattern),
                func.lower(Mandate.resource_scope).contains(pattern),
                func.lower(Mandate.recipient_scope).contains(pattern),
                func.lower(Mandate.approver_id).contains(pattern),
                func.lower(Mandate.agent_id).contains(pattern),
            )
        )
    rows = db.scalars(
        statement.order_by(Mandate.issued_at.desc())
        .limit(min(max(limit, 0), 200))
        .offset(max(offset, 0))
    ).all()
    return {"items": [_serialize(m) for m in rows]}


@router.get("/mandates/{mandate_id}")
def get_mandate(
    mandate_id: str, db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)
) -> dict:
    mandate = db.get(Mandate, mandate_id)
    if mandate is None:
        raise HTTPException(status_code=404, detail="Mandate tidak ditemukan.")
    assert_tenant_access(caller, mandate.tenant_id, resource="Mandate")
    return _serialize(mandate)


@router.post("/mandates/{mandate_id}/revoke")
def revoke(
    mandate_id: str,
    payload: RevokeRequest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("revoke_mandate")),
) -> dict:
    existing = db.get(Mandate, mandate_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Mandate tidak ditemukan.")
    assert_tenant_access(caller, existing.tenant_id, resource="Mandate")
    # Revoke hanya oleh pemilik mandate atau issuer (approver); baris lama
    # tanpa pemilik (owner_principal_id NULL) cukup dicocokkan ke approver_id.
    # Pemanggil tanpa principal_id tidak pernah cocok, termasuk ke NULL.
    if caller.principal_id is None or caller.principal_id not in (
        existing.owner_principal_id,
        existing.approver_id,
    ):
        audit_repo.append_event(
            db,
            event_type="mandate_revoke_denied",
            actor=caller.principal_id or "",
            scope=caller.scope,
            action="revoke_mandate",
            resource=mandate_id,
            decision="deny",
            plan_id=existing.plan_id,
            mandate_id=mandate_id,
            tenant_id=existing.tenant_id,
            detail={"code": "MANDATE_REVOKE_FORBIDDEN", "reason": payload.reason},
        )
        db.commit()
        raise HTTPException(
            status_code=403,
            detail={
                "code": "MANDATE_REVOKE_FORBIDDEN",
                "message": "Hanya pemilik atau issuer mandate yang dapat mencabutnya.",
            },
        )
    try:
        mandate = mandate_service.revoke(db, mandate_id, payload.reason)
    except MandateError as exc:
        raise HTTPException(status_code=404, detail={"code": exc.code, "message": exc.message}) from exc
    audit_repo.append_event(
        db,
        event_type="mandate_revoked",
        actor="dashboard",
        scope=caller.scope,
        action="revoke_mandate",
        resource=mandate_id,
        decision="allow",
        plan_id=mandate.plan_id,
        mandate_id=mandate.id,
        tenant_id=caller.tenant_id,
        detail={"reason": payload.reason},
    )
    db.commit()
    return _serialize(mandate)
