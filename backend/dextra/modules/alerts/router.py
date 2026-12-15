"""Feed plans untuk alerts scan (DetectInput.plans dari DB nyata).

GET /alerts/plans: work request dari conversation milik tenant
pemanggil, bentuk persis ConversationPlanFact detect.ts. Scan produksi
(packages/alerts) bisa mengisi `plans` dari sini sehingga
`conversation_work_request` fire tanpa `ScanOptions.detect` manual.
Tenant-scoped, capability view_own.

Alert deliveries: durable record of packages/alerts dispatch outcomes.
POST (best-effort from the alerts CLI) requires `ingest_audit` — the same
write capability the audit ingest endpoint uses, held by the ops scope
token (DEXTRA_OPS_TOKEN, which scan.ts prefers) and the admin role. The
agent scope token deliberately lacks it, so a delivery record from an
agent-token-only deployment fails closed (403) and the CLI falls back to
its stderr record. GET requires `view_audit` (ops/approver/auditor/admin).
Tenant always comes from the caller, never the body.
"""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, require_capability
from ...database.base import new_id, utcnow
from ...database.session import get_db
from ...models.alerts import ALERT_DELIVERY_STATUSES, AlertDelivery
from ...repositories import audit as audit_repo
from ...repositories.plans import list_conversation_work_requests

router = APIRouter(tags=["alerts"])


@router.get("/alerts/plans")
def alerts_plans(
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_own")),
) -> dict:
    tenant_id = require_tenant(caller)
    return {"items": list_conversation_work_requests(db, tenant_id), "tenant_id": tenant_id}


class AlertDeliveryCreate(BaseModel):
    alert_hash: str = Field(min_length=1, max_length=64)
    kind: str = Field(min_length=1, max_length=64)
    provider: str = Field(min_length=1, max_length=64)
    status: str = Field(min_length=1, max_length=16)
    detail: dict | list | None = None


def _serialize_delivery(row: AlertDelivery) -> dict:
    detail = row.detail_json
    if isinstance(detail, str):
        try:
            detail = json.loads(detail)
        except (TypeError, ValueError):
            detail = None
    return {
        "id": row.id,
        "tenant_id": row.tenant_id,
        "alert_hash": row.alert_hash,
        "kind": row.kind,
        "provider": row.provider,
        "status": row.status,
        "detail": detail,
        "delivered_at": row.delivered_at.isoformat() if row.delivered_at else None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


@router.post("/alerts/deliveries", status_code=201)
def create_alert_delivery(
    payload: AlertDeliveryCreate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("ingest_audit")),
) -> dict:
    """Record one dispatch outcome from the alerts CLI (best-effort there).

    ``status`` is validated against ALERT_DELIVERY_STATUSES; unknown values
    are rejected (422), never stored as-is.
    """
    tenant_id = require_tenant(caller)
    status = payload.status.strip().lower()
    if status not in ALERT_DELIVERY_STATUSES:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "UNKNOWN_DELIVERY_STATUS",
                "message": "Status delivery tidak dikenal. Pilihan: " + ", ".join(ALERT_DELIVERY_STATUSES),
            },
        )
    row = AlertDelivery(
        id=new_id("ald"),
        tenant_id=tenant_id,
        alert_hash=payload.alert_hash.strip(),
        kind=payload.kind.strip(),
        provider=payload.provider.strip(),
        status=status,
        detail_json=payload.detail,
        delivered_at=utcnow(),
    )
    db.add(row)
    audit_repo.append_event(
        db,
        event_type="alert_delivery_recorded",
        actor=caller.principal_id or caller.email or caller.scope,
        scope=caller.scope,
        action="record_alert_delivery",
        resource=row.id,
        decision="allow",
        tenant_id=tenant_id,
        detail={
            "alert_hash": row.alert_hash,
            "kind": row.kind,
            "provider": row.provider,
            "status": row.status,
        },
    )
    db.commit()
    db.refresh(row)
    return _serialize_delivery(row)


@router.get("/alerts/deliveries")
def list_alert_deliveries(
    alert_hash: str | None = Query(default=None),
    limit: int = Query(default=50),
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_audit")),
) -> dict:
    """Tenant-scoped delivery list, newest first (dedupe checks read this)."""
    require_tenant(caller)
    statement = scope_to_tenant(select(AlertDelivery), AlertDelivery, caller)
    if alert_hash:
        statement = statement.where(AlertDelivery.alert_hash == alert_hash.strip())
    cap = min(max(limit, 1), 200)
    rows = db.scalars(
        statement.order_by(AlertDelivery.delivered_at.desc(), AlertDelivery.id.desc()).limit(cap)
    ).all()
    return {"items": [_serialize_delivery(r) for r in rows], "tenant_id": caller.tenant_id}
