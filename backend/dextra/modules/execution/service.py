"""Eksekusi terkontrol.

Urutan yang tidak boleh dibalik:
1. validasi mandate (ulang, tepat sebelum aksi),
2. cek idempotensi di database,
3. jalankan aksi,
4. catat hasil + audit.
"""
from __future__ import annotations

import json
import secrets
import time
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ...governance import mandate as mandate_service
from ...governance.mandate import MandateError
from ...models.execution import ActionRecord, Execution, ExecutionStep
from ...models.governance import Mandate
from ...repositories import audit as audit_repo


class ExecutionError(Exception):
    # status_code: pemetaan HTTP di router. Default 409 mempertahankan kontrak
    # lama; derivasi (422) dan owner mismatch (403) menyebut status sendiri.
    def __init__(self, code: str, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


ADAPTER_NAME = "outbox"

# Pesan client-facing untuk kegagalan adapter: generik dan stabil. Detail
# exception internal (teks exception bisa memuat path/SQL/isi adapter) tidak pernah
# sampai ke HTTP response atau result tersimpan; nama kelas exception cukup
# untuk audit internal.
EXECUTOR_FAILURE_MESSAGE = (
    "Eksekusi gagal di executor. Hubungi administrator dengan execution id."
)

OUTBOX_DIR = Path("data/outbox")


def _ensure_outbox() -> Path:
    OUTBOX_DIR.mkdir(parents=True, exist_ok=True)
    return OUTBOX_DIR


def _adapter_email(params: dict) -> tuple[str, Path]:
    msg = EmailMessage()
    msg["From"] = params.get("from", "noreply@dextra.local")
    msg["To"] = params.get("to", "")
    msg["Subject"] = params.get("subject", "")
    msg["Date"] = datetime.now(timezone.utc).strftime("%a, %d %b %Y %H:%M:%S %z")
    msg.set_content(params.get("body", ""))
    rid = uuid.uuid4().hex
    path = _ensure_outbox() / f"{rid}.eml"
    path.write_bytes(msg.as_bytes())
    return rid, path


def _adapter_calendar(params: dict) -> tuple[str, Path]:
    rid = uuid.uuid4().hex
    start = params.get("start", "")
    end = params.get("end", "")
    title = params.get("title", "")
    content = (
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//dextra//outbox//EN\r\n"
        "BEGIN:VEVENT\r\n"
        f"UID:{rid}\r\n"
        f"SUMMARY:{title}\r\n"
        f"DTSTART:{start}\r\n"
        f"DTEND:{end}\r\n"
        "END:VEVENT\r\nEND:VCALENDAR\r\n"
    )
    path = _ensure_outbox() / f"{rid}.ics"
    path.write_text(content, encoding="utf-8")
    return rid, path


def _adapter_task(params: dict) -> tuple[str, Path]:
    rid = uuid.uuid4().hex
    payload = {"id": rid, **{k: v for k, v in params.items()}}
    path = _ensure_outbox() / f"{rid}.task.json"
    path.write_text(json.dumps(payload, sort_keys=True), encoding="utf-8")
    return rid, path


ACTION_ADAPTERS = {
    "send_email": _adapter_email,
    "email": _adapter_email,
    "create_calendar_event": _adapter_calendar,
    "calendar": _adapter_calendar,
    "create_task": _adapter_task,
    "task": _adapter_task,
}


def _numeric_usage_value(source: dict, keys: tuple[str, ...]):
    """First present, genuinely numeric (non-bool) value among ``keys``."""
    for key in keys:
        value = source.get(key)
        if isinstance(value, bool):
            continue
        if isinstance(value, (int, float)):
            return value
    return None


def usage_from_result(result: dict | None) -> tuple[int | None, int | None, float | None]:
    """(tokens_in, tokens_out, cost_usd) measured in an executor result.

    Inventory (verified in code): no current adapter reports usage — the
    outbox adapters here return only a result id, and the MCP handlers
    synthesize ``usage`` with null tokens/cost over the backend row. So
    this copies values only when a future adapter result actually carries
    them, at the top level or under a nested ``usage`` dict, under the
    keys tokens_in/input_tokens, tokens_out/output_tokens, and
    cost_usd/total_cost. Absent or invalid values stay NULL: a missing
    measurement is never fabricated as 0. Negative values are rejected.
    """
    if not isinstance(result, dict):
        return None, None, None
    nested = result.get("usage") if isinstance(result.get("usage"), dict) else {}

    def pick(keys: tuple[str, ...]):
        value = _numeric_usage_value(result, keys)
        if value is None:
            value = _numeric_usage_value(nested, keys)
        return value

    tokens_in = pick(("tokens_in", "input_tokens"))
    tokens_out = pick(("tokens_out", "output_tokens"))
    cost = pick(("cost_usd", "total_cost"))
    return (
        int(tokens_in) if tokens_in is not None and tokens_in >= 0 else None,
        int(tokens_out) if tokens_out is not None and tokens_out >= 0 else None,
        float(cost) if cost is not None and cost >= 0 else None,
    )


def _dispatch(action_type: str, params: dict) -> tuple[str, Path]:
    adapter = ACTION_ADAPTERS.get((action_type or "").lower())
    if adapter is None:
        raise ExecutionError("UNSUPPORTED_ACTION_TYPE", f"Jenis aksi tidak didukung: {action_type}")
    return adapter(params)


def execute(
    db: Session,
    *,
    mandate_id: str,
    action_id: str,
    action_type: str | None = None,
    params: dict | None = None,
    actor: str,
    principal_id: str | None = None,
    correlation_id: str = "",
    tenant_id: str | None = None,
) -> Execution:
    if not tenant_id:
        raise ExecutionError("TENANT_REQUIRED", "Tenant wajib diisi untuk eksekusi.")

    def deny(
        code: str, message: str, status_code: int = 409, audit_action: str | None = None,
        audit_code: str | None = None,
    ) -> None:
        audit_repo.append_event(
            db, event_type="action_blocked", actor=actor, scope="ops",
            action=audit_action or action_type or "", resource=mandate_id, decision="deny",
            mandate_id=mandate_id, tenant_id=tenant_id, correlation_id=correlation_id,
            detail={"code": audit_code or code, "message": message},
        )
        db.commit()
        raise ExecutionError(code, message, status_code=status_code)

    owned = db.get(Mandate, mandate_id)
    if owned is None or owned.tenant_id != tenant_id:
        deny("MANDATE_NOT_FOUND", "Mandate tidak ditemukan.", audit_action="",
             audit_code="MANDATE_TENANT_MISMATCH")

    # Pemilik mandate mengeksekusi sendiri, hanya bila principal eksplisit
    # diteruskan (jalur HTTP/MCP dari CallerContext dan workflow engine
    # yang meneruskan principal_id pemanggil/resumer). Tanpa principal
    # eksplisit, jalur tetap tunduk pada capability gate + tenant.
    # NULL owner (baris lama): tenant+capability saja.
    if principal_id is not None:
        try:
            mandate_service.assert_owner_can_execute(owned, principal_id)
        except MandateError as exc:
            deny(exc.code, exc.message, status_code=403, audit_action=owned.action_type)

    # Field yang dihilangkan klien diturunkan dari plan tersimpan; field yang
    # dikirim tetap divalidasi ketat oleh validate_for_execution di bawah.
    if action_type is None or params is None:
        try:
            stored_type, stored_params = mandate_service.derive_stored_action(
                db, owned, action_id=action_id, tenant_id=tenant_id,
            )
        except MandateError as exc:
            deny(exc.code, exc.message, status_code=422, audit_action=owned.action_type)
        if action_type is None:
            action_type = stored_type
        if params is None:
            params = stored_params

    if (action_type or "").lower() not in ACTION_ADAPTERS:
        raise ExecutionError("UNSUPPORTED_ACTION_TYPE", f"Jenis aksi tidak didukung: {action_type}")
    params_digest = mandate_service.params_digest(params)
    key = f"{mandate_id}:{action_id}:{params_digest}"
    existing = db.scalar(select(Execution).where(Execution.idempotency_key == key))
    if existing is not None:
        if existing.tenant_id != tenant_id:
            raise ExecutionError("MANDATE_NOT_FOUND", "Mandate tidak ditemukan.")
        return existing

    try:
        mandate = mandate_service.validate_for_execution(
            db, mandate_id=mandate_id, action_id=action_id, params=params,
            tenant_id=tenant_id, action_type=action_type,
        )
    except MandateError as exc:
        deny(exc.code, exc.message, audit_action=action_type)

    started = datetime.now(timezone.utc)
    execution = Execution(
        id=f"exe_{int(time.time() * 1000)}_{secrets.token_hex(3)}",
        plan_id=mandate.plan_id,
        mandate_id=mandate.id,
        tenant_id=tenant_id if tenant_id is not None else mandate.tenant_id,
        action_id=action_id,
        agent_id=mandate.agent_id,
        adapter=ADAPTER_NAME,
        status="running",
        idempotency_key=key,
        params_digest=params_digest,
        started_at=started,
        correlation_id=correlation_id,
    )
    db.add(execution)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        again = db.scalar(select(Execution).where(Execution.idempotency_key == key))
        if again is None:
            raise
        return again

    db.add(ExecutionStep(
        id=f"stp_{execution.id}_1", execution_id=execution.id, seq=1,
        name="mandate_validated", status="succeeded", detail=f"nonce={mandate.nonce}",
    ))

    # retry dispatch
    delays = [0.05, 0.1, 0.2]
    result_id = None
    path = None
    last_exc = None
    for attempt in range(3):
        try:
            result_id, path = _dispatch(action_type, params)
            last_exc = None
            break
        except Exception as exc:  # noqa
            last_exc = exc
            if attempt < 2:
                time.sleep(delays[attempt])
    if last_exc is not None:
        finished = datetime.now(timezone.utc)
        execution.status = "failed"
        execution.finished_at = finished
        execution.duration_ms = int((finished - started).total_seconds() * 1000)
        db.add(ExecutionStep(
            id=f"stp_{execution.id}_2", execution_id=execution.id, seq=2,
            name="action_executed", status="failed",
            detail=f"error_class={type(last_exc).__name__}",
        ))
        execution.error = "EXECUTOR_FAILURE"
        audit_repo.append_event(
            db, event_type="action_blocked", actor=actor, scope="ops",
            action=action_type, resource=mandate_id, decision="deny",
            plan_id=mandate.plan_id, mandate_id=mandate.id, execution_id=execution.id,
            tenant_id=tenant_id or mandate.tenant_id, correlation_id=correlation_id,
            detail={"code": "EXECUTOR_FAILURE", "message": EXECUTOR_FAILURE_MESSAGE,
                    "error_class": type(last_exc).__name__},
        )
        db.commit()
        raise ExecutionError("EXECUTOR_FAILURE", EXECUTOR_FAILURE_MESSAGE)

    # result_id mengidentifikasi artefak outbox; path filesystem tidak
    # disimpan/dikembalikan (path internal server, bukan kontrak API).
    result = {
        "adapter": ADAPTER_NAME,
        "provider": "outbox",
        "result_id": result_id,
        "action_type": action_type,
    }
    finished = datetime.now(timezone.utc)
    execution.status = "succeeded"
    execution.finished_at = finished
    execution.duration_ms = int((finished - started).total_seconds() * 1000)
    execution.result_json = json.dumps(result, sort_keys=True)
    execution.tokens_in, execution.tokens_out, execution.cost_usd = usage_from_result(result)
    mandate.status = "executing"

    db.add(ActionRecord(
        id=f"act_{execution.id}", execution_id=execution.id,
        action_type=action_type, params_json=json.dumps(params, sort_keys=True),
        params_hash=mandate.params_hash,
    ))
    db.add(ExecutionStep(
        id=f"stp_{execution.id}_2", execution_id=execution.id, seq=2,
        name="action_executed", status="succeeded",
        detail=f"result_id={result_id}",
    ))

    audit_repo.append_event(
        db, event_type="action_executed", actor=actor, scope="ops",
        action=action_type, resource=mandate_id, decision="allow",
        plan_id=mandate.plan_id, mandate_id=mandate.id, execution_id=execution.id,
        tenant_id=tenant_id or mandate.tenant_id, correlation_id=correlation_id,
        detail={"adapter": ADAPTER_NAME, "provider": "outbox", "result_id": result_id,
                "duration_ms": execution.duration_ms},
    )
    db.commit()
    return execution