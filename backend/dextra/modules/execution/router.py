"""Eksekusi: daftar jejak dan pemicu eksekusi terkontrol."""
from __future__ import annotations

from datetime import datetime, timezone

from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.session import get_db
from ...models.execution import Execution
from ...models.governance import Mandate
from ...repositories import audit as audit_repo
from .service import EXECUTOR_FAILURE_MESSAGE, ExecutionError, execute as run_execution

router = APIRouter(tags=["execution"])


def _safe_error_message(exc: ExecutionError) -> str:
    # Kegagalan executor selalu generik di client, apa pun isi exception
    # internal di service. Kode lain membawa pesan server yang sudah aman.
    if exc.code == "EXECUTOR_FAILURE":
        return EXECUTOR_FAILURE_MESSAGE
    return exc.message


class ExecuteRequest(BaseModel):
    mandate_id: str
    action_id: str
    # Optional: bila dihilangkan, nilai diturunkan server dari plan tersimpan
    # (lihat service.execute). None != {}: params eksplisit {} tetap ketat.
    action_type: str | None = Field(default=None, min_length=1, max_length=64)
    params: dict | None = None
    correlation_id: str = ""


class CancelRequest(BaseModel):
    reason: str = Field(default="", max_length=500)


# Execution status vocabulary (models/execution.py EXECUTION_STATUSES):
# pending, running, succeeded, failed, blocked, skipped. There is no
# "queued" value; "cancelled" below is a new terminal status introduced by
# the cancel endpoint (the status column is a free String(16), so storing
# it needs no schema change).
_CANCELLABLE_STATUSES = ("pending", "running")
_RETRYABLE_STATUSES = ("failed", "blocked")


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
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": _safe_error_message(exc)}) from exc
    return {
        "id": execution.id,
        "status": execution.status,
        "duration_ms": execution.duration_ms,
        "result": execution.result_json,
    }


def _tenant_execution(db: Session, caller: CallerContext, execution_id: str) -> Execution:
    # scope_to_tenant is fail-closed: a cross-tenant id is indistinguishable
    # from a missing one (404, no existence leak).
    statement = scope_to_tenant(
        select(Execution).where(Execution.id == execution_id), Execution, caller
    )
    execution = db.scalar(statement)
    if execution is None:
        raise HTTPException(status_code=404, detail="Eksekusi tidak ditemukan.")
    return execution


def _actor(caller: CallerContext) -> str:
    return caller.principal_id or caller.scope


def _audit_and_raise(
    db: Session,
    *,
    event_type: str,
    actor: str,
    tenant_id: str,
    execution: Execution,
    detail: dict,
    code: str,
    message: str,
) -> None:
    # Deny-path pattern (AGENTS.md sec.2 fixed item 4): commit the audit
    # event before raising so it survives rollback of the business write.
    audit_repo.append_event(
        db,
        event_type=event_type,
        actor=actor,
        scope="ops",
        action="",
        resource=execution.id,
        decision="deny",
        plan_id=execution.plan_id,
        mandate_id=execution.mandate_id,
        execution_id=execution.id,
        tenant_id=tenant_id,
        correlation_id=execution.correlation_id,
        detail={"code": code, "message": message, **detail},
    )
    db.commit()
    raise HTTPException(
        status_code=409, detail={"code": code, "message": message, **detail}
    )


@router.post("/executions/{execution_id}/cancel")
def cancel_execution(
    execution_id: str,
    payload: CancelRequest | None = None,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("execute")),
) -> dict:
    """Cancel a pending/running execution row (status -> "cancelled").

    Executions are synchronous outbox dispatch: service.execute creates the
    row in "running" and finishes it in the same request, so the rows this
    can actually cancel are pending rows and stuck/running rows (e.g. left
    behind by a crashed request; the worker marks stuck runs failed). This
    is honest lifecycle control over the stored row, not queue magic: it
    cannot interrupt a dispatch already in flight in another process.
    """
    tenant_id = require_tenant(caller)
    execution = _tenant_execution(db, caller, execution_id)
    actor = _actor(caller)
    if execution.status not in _CANCELLABLE_STATUSES:
        _audit_and_raise(
            db,
            event_type="execution_cancel_blocked",
            actor=actor,
            tenant_id=tenant_id,
            execution=execution,
            detail={"status": execution.status},
            code="EXECUTION_NOT_CANCELLABLE",
            message=f"Eksekusi berstatus {execution.status} tidak dapat dibatalkan.",
        )
    previous_status = execution.status
    execution.status = "cancelled"
    if execution.finished_at is None:
        execution.finished_at = datetime.now(timezone.utc)
    reason = payload.reason if payload is not None else ""
    audit_repo.append_event(
        db,
        event_type="execution_cancelled",
        actor=actor,
        scope="ops",
        action="",
        resource=execution.id,
        decision="allow",
        plan_id=execution.plan_id,
        mandate_id=execution.mandate_id,
        execution_id=execution.id,
        tenant_id=tenant_id,
        correlation_id=execution.correlation_id,
        detail={
            "code": "EXECUTION_CANCELLED",
            "previous_status": previous_status,
            "reason": reason,
        },
    )
    db.commit()
    return _execution_item(execution)


@router.post("/executions/{execution_id}/retry", status_code=201)
def retry_execution(
    execution_id: str,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("execute")),
) -> dict:
    """Bounded retry of a failed/blocked execution under its mandate.

    The mandate nonce is single-use: governance.mandate.validate_for_
    execution sets nonce_used_at immediately before dispatch, and
    service.execute creates the execution row only after that. A failed
    execution therefore normally has a consumed nonce, and replaying the
    mandate would violate single-use semantics — so this endpoint never
    replays a consumed mandate. When the nonce is consumed it returns 409
    RETRY_REQUIRES_NEW_MANDATE naming the original execution and mandate,
    so the caller can create a fresh approval/mandate.

    Only when the nonce is still unused (the original row failed before
    mandate consumption, e.g. a legacy/manual pending row that was marked
    failed) does it re-run service.execute with server-derived stored
    actionType/params. The new row is linked to the original via
    correlation_id = original execution id for traceability. Note the
    idempotency contract (mandate_id:action_id:params_digest): if a row
    with that key already exists, service.execute returns that existing
    row instead of creating a new one; this endpoint detects that case
    and refuses to present the old row as a retry (409, new mandate
    required). Expiry/revocation of an unused mandate is still enforced
    by validate_for_execution inside service.execute.
    """
    tenant_id = require_tenant(caller)
    original = _tenant_execution(db, caller, execution_id)
    actor = _actor(caller)
    if original.status not in _RETRYABLE_STATUSES:
        _audit_and_raise(
            db,
            event_type="execution_retry_blocked",
            actor=actor,
            tenant_id=tenant_id,
            execution=original,
            detail={
                "status": original.status,
                "original_execution_id": original.id,
                "mandate_id": original.mandate_id,
            },
            code="EXECUTION_NOT_RETRYABLE",
            message=f"Eksekusi berstatus {original.status} tidak dapat diulang.",
        )
    mandate = db.get(Mandate, original.mandate_id)
    if mandate is None or mandate.tenant_id != tenant_id:
        _audit_and_raise(
            db,
            event_type="execution_retry_blocked",
            actor=actor,
            tenant_id=tenant_id,
            execution=original,
            detail={
                "original_execution_id": original.id,
                "mandate_id": original.mandate_id,
            },
            code="MANDATE_NOT_FOUND",
            message="Mandate eksekusi asal tidak ditemukan.",
        )
    if mandate.nonce_used_at is not None:
        _audit_and_raise(
            db,
            event_type="execution_retry_blocked",
            actor=actor,
            tenant_id=tenant_id,
            execution=original,
            detail={
                "original_execution_id": original.id,
                "mandate_id": mandate.id,
            },
            code="RETRY_REQUIRES_NEW_MANDATE",
            message=(
                "Nonce mandate sudah terpakai oleh eksekusi asal; "
                "buat approval/mandate baru untuk mencoba lagi."
            ),
        )
    audit_repo.append_event(
        db,
        event_type="execution_retry_requested",
        actor=actor,
        scope="ops",
        action="",
        resource=original.id,
        decision="allow",
        plan_id=original.plan_id,
        mandate_id=original.mandate_id,
        execution_id=original.id,
        tenant_id=tenant_id,
        correlation_id=original.id,
        detail={
            "code": "EXECUTION_RETRY_REQUESTED",
            "original_execution_id": original.id,
            "mandate_id": mandate.id,
        },
    )
    db.commit()
    try:
        execution = run_execution(
            db,
            mandate_id=original.mandate_id,
            action_id=original.action_id,
            action_type=None,
            params=None,
            actor=actor,
            principal_id=caller.principal_id,
            correlation_id=original.id,
            tenant_id=tenant_id,
        )
    except ExecutionError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "code": exc.code,
                "message": _safe_error_message(exc),
                "original_execution_id": original.id,
                "mandate_id": original.mandate_id,
            },
        ) from exc
    if execution.id == original.id:
        # Idempotency returned the original row; no new execution happened.
        _audit_and_raise(
            db,
            event_type="execution_retry_blocked",
            actor=actor,
            tenant_id=tenant_id,
            execution=original,
            detail={
                "original_execution_id": original.id,
                "mandate_id": original.mandate_id,
            },
            code="RETRY_REQUIRES_NEW_MANDATE",
            message=(
                "Baris eksekusi dengan kunci idempotensi yang sama sudah ada; "
                "buat approval/mandate baru untuk mencoba lagi."
            ),
        )
    return {
        "id": execution.id,
        "status": execution.status,
        "duration_ms": execution.duration_ms,
        "result": execution.result_json,
        "original_execution_id": original.id,
        "correlation_id": execution.correlation_id,
    }
