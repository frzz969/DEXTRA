"""Eksekusi: daftar jejak dan pemicu eksekusi terkontrol."""
from __future__ import annotations

from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.session import get_db
from ...models.execution import Execution
from .service import ExecutionError, execute as run_execution

router = APIRouter(tags=["execution"])


class ExecuteRequest(BaseModel):
    mandate_id: str
    action_id: str
    # Optional: bila dihilangkan, nilai diturunkan server dari plan tersimpan
    # (lihat service.execute). None != {}: params eksplisit {} tetap ketat.
    action_type: str | None = Field(default=None, min_length=1, max_length=64)
    params: dict | None = None
    correlation_id: str = ""


def _execution_item(e: Execution) -> dict:
    return {
        "id": e.id,
        "plan_id": e.plan_id,
        "mandate_id": e.mandate_id,
        "action_id": e.action_id,
        "status": e.status,
        "adapter": e.adapter,
        "started_at": e.started_at.isoformat() if e.started_at else None,
        "finished_at": e.finished_at.isoformat() if e.finished_at else None,
        "duration_ms": e.duration_ms,
        "correlation_id": e.correlation_id,
        "agent_id": e.agent_id,
        "error": e.error,
        "created_at": e.created_at.isoformat() if e.created_at else None,
        "updated_at": e.updated_at.isoformat() if e.updated_at else None,
        "result": e.result_json,
    }


@router.get("/executions")
def list_executions(
    status: str | None = None,
    q: str | None = None,
    mandate_id: str | None = None,
    action_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(get_caller),
) -> dict:
    statement = scope_to_tenant(select(Execution), Execution, caller)
    if status:
        statement = statement.where(Execution.status == status)
    if mandate_id:
        statement = statement.where(Execution.mandate_id == mandate_id)
    if action_id:
        statement = statement.where(Execution.action_id == action_id)
    if q:
        pattern = q.lower()
        statement = statement.where(
            or_(
                func.lower(Execution.id).contains(pattern),
                func.lower(Execution.plan_id).contains(pattern),
                func.lower(Execution.mandate_id).contains(pattern),
                func.lower(Execution.action_id).contains(pattern),
                func.lower(Execution.adapter).contains(pattern),
                func.lower(Execution.correlation_id).contains(pattern),
            )
        )
    rows = db.scalars(
        statement.order_by(Execution.created_at.desc())
        .limit(min(max(limit, 0), 200))
        .offset(max(offset, 0))
    ).all()
    return {"items": [_execution_item(e) for e in rows]}


@router.get("/executions/{execution_id}")
def get_execution(
    execution_id: str,
    db: Session = Depends(get_db),
    # Sama dengan list: autentikasi pemanggil, tanpa capability khusus;
    # tenant scope tetap fail-closed lewat scope_to_tenant.
    caller: CallerContext = Depends(get_caller),
) -> dict:
    statement = scope_to_tenant(
        select(Execution).where(Execution.id == execution_id), Execution, caller
    )
    execution = db.scalar(statement)
    if execution is None:
        raise HTTPException(status_code=404, detail="Eksekusi tidak ditemukan.")
    return _execution_item(execution)


@router.post("/executions", status_code=201)
def create_execution(
    payload: ExecuteRequest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("execute")),
) -> dict:
    try:
        execution = run_execution(
            db,
            mandate_id=payload.mandate_id,
            action_id=payload.action_id,
            action_type=payload.action_type,
            params=payload.params,
            actor=caller.principal_id or caller.scope,
            principal_id=caller.principal_id,
            correlation_id=payload.correlation_id,
            tenant_id=require_tenant(caller),
        )
    except ExecutionError as exc:
        # Umumnya 409 (ditolak aturan); derivasi gagal 422, owner mismatch 403.
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
    return {
        "id": execution.id,
        "status": execution.status,
        "duration_ms": execution.duration_ms,
        "result": execution.result_json,
    }
