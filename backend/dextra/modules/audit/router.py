"""Audit trail: baca dan verifikasi rantai hash."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant
from ...core.security import CallerContext, require_capability
from ...database.session import get_db
from ...models.audit import AuditEvent
from ...repositories import audit as audit_repo
from ...repositories.audit_export import build_export

router = APIRouter(tags=["audit"])


class McpUnauthorizedIngest(BaseModel):
    tool: str = Field(max_length=128)
    reason: str = Field(max_length=512)
    scope: str = Field(default="none", max_length=64)


@router.post("/audit-events/ingest", status_code=201)
def ingest_mcp_unauthorized(
    body: McpUnauthorizedIngest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("ingest_audit")),
) -> dict:
    """Catat panggilan MCP yang ditolak ke rantai hash.

    Dipanggil gateway MCP dengan token ops server-side (capability
    `ingest_audit`, terpisah dari `view_audit` agar pembaca audit tidak
    bisa menulis event); tenant wajib dari pemanggil, bukan dari body.
    Token klien tidak diterima dan tidak pernah dicatat."""
    tenant_id = require_tenant(caller)
    audit_repo.append_event(
        db,
        event_type="mcp_unauthorized",
        #: Pengecualian label aktor generik yang terdokumentasi: event ini
        #: melaporkan penolakan atas pemanggil yang tidak terautentikasi
        #: (tidak ada principal nyata untuk dicatat); identitas yang
        #: diketahui dibawa `detail` (tool/reason/scope), bukan aktor.
        actor="mcp_gateway",
        scope=body.scope or "none",
        decision="deny",
        detail={"tool": body.tool, "reason": body.reason, "scope": body.scope},
        tenant_id=tenant_id,
    )
    db.commit()
    return {"ok": True}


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
                "type": e.event_type,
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


@router.get("/audit-events/export")
def export_audit_events(
    manifest: bool = False,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_audit")),
) -> Response:
    """P4 export: tenant audit rows (seq ASC) as TS-canonical JSONL (format 1.0.0).

    `?manifest=1` returns the strict manifest.ts manifest JSON instead of the
    JSONL download. Exported hashes are recomputed TS canonical hashes chained
    within this export; DB entry_hash consistency is checked in build_export
    but is not a manifest field (the TS schema is strict)."""
    tenant_id = require_tenant(caller)
    rows = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.tenant_id == tenant_id)
        .order_by(AuditEvent.seq.asc())
    ).all()
    exported_by = caller.principal_id or f"scope:{caller.scope}"
    result = build_export(rows, exported_by=exported_by)
    if manifest:
        return JSONResponse(result["manifest"])
    export_id = result["manifest"]["export_id"]
    return Response(
        content="".join(result["lines"]),
        media_type="application/x-ndjson",
        headers={
            "Content-Disposition": f'attachment; filename="{export_id}.jsonl"',
        },
    )


@router.get("/audit-events/verify")
def verify_audit(
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_audit")),
) -> dict:
    """Membuktikan rantai utuh. Kalau ada baris yang disunting, `broken_at_seq` menunjuk lokasinya."""
    return audit_repo.verify_chain(db)
