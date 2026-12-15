"""Audit trail: baca dan verifikasi rantai hash."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant
from ...core.security import CallerContext, require_capability
from ...database.session import get_db
from ...models.audit import AuditEvent
from ...repositories import audit as audit_repo

router = APIRouter(tags=["audit"])


@router.get("/audit-events")
def list_audit_events(
    q: str | None = None,
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_audit")),
) -> dict:
    tenant_id = require_tenant(caller)
    statement = (
        select(AuditEvent)
        .where(AuditEvent.tenant_id == tenant_id)
    )
    if q:
        pattern = q.lower()
        statement = statement.where(
            or_(
                func.lower(AuditEvent.event_type).contains(pattern),
                func.lower(AuditEvent.actor).contains(pattern),
                func.lower(AuditEvent.action).contains(pattern),
                func.lower(AuditEvent.resource).contains(pattern),
                func.lower(AuditEvent.decision).contains(pattern),
                func.lower(AuditEvent.plan_id).contains(pattern),
                func.lower(AuditEvent.mandate_id).contains(pattern),
                func.lower(AuditEvent.execution_id).contains(pattern),
                func.lower(AuditEvent.correlation_id).contains(pattern),
                func.lower(AuditEvent.detail_json).contains(pattern),
            )
        )
    events = db.scalars(
        statement.order_by(AuditEvent.seq.desc())
        .limit(min(max(limit, 0), 500))
        .offset(max(offset, 0))
    ).all()
    return {
        "items": [
            {
                "id": e.id,
                "seq": e.seq,
                "at": e.at.isoformat(),
                "event_type": e.event_type,
                "actor": e.actor,
                "scope": e.scope,
                "action": e.action,
                "resource": e.resource,
                "decision": e.decision,
                "plan_id": e.plan_id,
                "mandate_id": e.mandate_id,
                "execution_id": e.execution_id,
                "correlation_id": e.correlation_id,
                "detail": json.loads(e.detail_json or "{}"),
                "entry_hash": e.entry_hash,
            }
            for e in events
        ]
    }


@router.get("/audit-events/verify")
def verify_audit(
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_audit")),
) -> dict:
    """Membuktikan rantai utuh. Kalau ada baris yang disunting, `broken_at_seq` menunjuk lokasinya."""
    return audit_repo.verify_chain(db)
