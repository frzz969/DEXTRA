"""Integrasi Office Agent ke fondasi tata kelola.

Alur yang dijaga:

    dokumen (tidak dipercaya)
      -> Office Agent: intake, normalisasi, dekomposisi, klarifikasi
      -> POST /office-agent/plans        (create_request, tersimpan per tenant)
      -> POST .../actions/{id}/approve   (approve, manusia)
      -> Approval Engine -> Mandate Engine
      -> POST /executions                (execute, Execution Gateway)
      -> Audit Chain

Modul ini hanya mengisi dua kotak pertama dan menyerahkan sisanya ke mesin yang
sudah ada. Tidak ada gateway kedua, tidak ada audit store kedua, tidak ada
penerbitan mandate sendiri.

Identitas: rencana boleh dikirim oleh sesi manusia atau oleh service account
(worker Office Agent). Keduanya menghasilkan `tenant_id` yang sama dan
capability yang dihitung server. Tidak ada jalur "agent mode" yang melewati
otorisasi.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session as DbSession

from ...core.authz import require_tenant
from ...core.security import CallerContext, require_capability
from ...database.base import new_id
from ...database.session import get_db
from ...governance import approval as approval_service
from ...governance.approval import ApprovalChallengeError, PolicyDenied
from ...governance.mandate import MandateError
from ...models.governance import Approval, ApprovalChallenge, Mandate
from ...models.identity import Session as AuthSession
from ...models.office import OfficeIntake, OfficePlanRequest
from ...repositories import audit as audit_repo
from . import intake_rules

router = APIRouter(tags=["office-agent"])


class OfficeAction(BaseModel):
    action_id: str = Field(min_length=1, max_length=64)
    action_type: str = Field(min_length=1, max_length=64)
    params: dict = Field(default_factory=dict)
    #: Dari mana tindakan ini berasal di dokumen (blok, baris).
    source_ref: dict = Field(default_factory=dict)


class OfficePlanPayload(BaseModel):
    request_id: str = Field(min_length=4, max_length=96)
    plan_id: str = Field(min_length=1, max_length=96)
    plan_hash: str = Field(default="", max_length=128)
    source: dict = Field(default_factory=dict)
    document: dict = Field(default_factory=dict)
    actions: list[OfficeAction] = Field(min_length=1, max_length=50)
    findings: list[dict] = Field(default_factory=list, max_length=100)
    validation: dict = Field(default_factory=dict)


class ApproveActionRequest(BaseModel):
    reason: str = Field(default="", max_length=500)
    ttl_minutes: int = Field(default=30, ge=1, le=1440)
    decision: str = Field(default="approved", pattern="^(approved|rejected)$")
    agent_id: str | None = None
    approval_token: str = ""


def _serialize(row: OfficePlanRequest) -> dict:
    return {
        "id": row.id,
        "request_id": row.request_id,
        "plan_id": row.plan_id,
        "plan_hash": row.plan_hash,
        "status": row.status,
        "actions": json.loads(row.actions_json or "[]"),
        "findings": json.loads(row.findings_json or "[]"),
        "validation": json.loads(row.validation_json or "{}"),
        "source": json.loads(row.source_json or "{}"),
        "document": json.loads(row.document_json or "{}"),
        "created_by_user_id": row.created_by_user_id,
        "created_by_service_account_id": row.created_by_service_account_id,
        "created_by": row.created_by_user_id or row.created_by_service_account_id,
        "requester": row.created_by_user_id or row.created_by_service_account_id,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def _hash_actions(actions: list[dict]) -> str:
    canonical = json.dumps(actions, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _store_plan(
    db: DbSession,
    caller: CallerContext,
    tenant_id: str,
    *,
    request_id: str,
    plan_id: str,
    source: dict,
    document: dict,
    actions: list[dict],
    findings: list[dict],
    validation: dict,
    expected_plan_hash: str = "",
) -> OfficePlanRequest:
    """Satu jalur submit rencana: hash dihitung server, params tersimpan server.

    Dipakai POST /office-agent/plans dan intake yang selesai klarifikasi.
    Tidak commit; pemanggil yang commit agar intake + rencana atomik.
    """
    existing = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.tenant_id == tenant_id,
            OfficePlanRequest.request_id == request_id,
        )
    )
    if existing is not None:
        # Idempotensi: kiriman ulang mengembalikan rencana yang sama, bukan
        # menduplikasi tindakan yang nanti akan disetujui dua kali.
        return existing

    computed = _hash_actions(actions)
    if expected_plan_hash and expected_plan_hash != computed:
        raise HTTPException(status_code=422, detail={"code": "PLAN_HASH_MISMATCH", "message": "plan_hash mismatch"})
    seen = set()
    for action in actions:
        if action["action_id"] in seen:
            raise HTTPException(
                status_code=422, detail=f"action_id duplikat: {action['action_id']}"
            )
        seen.add(action["action_id"])

    row = OfficePlanRequest(
        id=new_id("ofp"),
        tenant_id=tenant_id,
        request_id=request_id,
        plan_id=plan_id,
        plan_hash=computed,
        source_json=json.dumps(source, sort_keys=True),
        document_json=json.dumps(document, sort_keys=True),
        actions_json=json.dumps(actions, sort_keys=True),
        findings_json=json.dumps(findings, sort_keys=True),
        validation_json=json.dumps(validation, sort_keys=True),
        status="received",
        created_by_user_id=caller.principal_id if caller.auth_kind == "session" else None,
        created_by_service_account_id=caller.principal_id
        if caller.auth_kind == "service_token"
        else None,
    )
    db.add(row)
    audit_repo.append_event(
        db,
        event_type="office_plan_received",
        actor="service" if caller.auth_kind == "service_token" else "user",
        scope=caller.scope,
        action="submit_office_plan",
        resource=row.plan_id,
        decision="allow",
        tenant_id=caller.tenant_id,
        detail={
            "request_id": row.request_id,
            "actions": len(actions),
            "findings": len(findings),
        },
    )
    return row


@router.post("/office-agent/plans", status_code=201)
def submit_plan(
    payload: OfficePlanPayload,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    tenant_id = require_tenant(caller)
    row = _store_plan(
        db,
        caller,
        tenant_id,
        request_id=payload.request_id,
        plan_id=payload.plan_id,
        source=payload.source,
        document=payload.document,
        actions=[action.model_dump() for action in payload.actions],
        findings=payload.findings,
        validation=payload.validation,
        expected_plan_hash=payload.plan_hash,
    )
    db.commit()
    return _serialize(row)


@router.get("/office-agent/plans")
def list_plans(
    status: str | None = None,
    q: str | None = None,
    action_id: str | None = None,
    limit: int = 100,
    offset: int = 0,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_own")),
) -> dict:
    tenant_id = require_tenant(caller)
    statement = (
        select(OfficePlanRequest)
        .where(OfficePlanRequest.tenant_id == tenant_id)
    )
    if status:
        statement = statement.where(OfficePlanRequest.status == status)
    if action_id:
        statement = statement.where(OfficePlanRequest.actions_json.contains(action_id))
    if q:
        pattern = q.lower()
        statement = statement.where(
            or_(
                func.lower(OfficePlanRequest.request_id).contains(pattern),
                func.lower(OfficePlanRequest.plan_id).contains(pattern),
                func.lower(OfficePlanRequest.plan_hash).contains(pattern),
                func.lower(OfficePlanRequest.source_json).contains(pattern),
                func.lower(OfficePlanRequest.document_json).contains(pattern),
                func.lower(OfficePlanRequest.actions_json).contains(pattern),
            )
        )
    rows = db.scalars(
        statement.order_by(OfficePlanRequest.created_at.desc())
        .limit(min(max(limit, 0), 100))
        .offset(max(offset, 0))
    ).all()
    return {"items": [_serialize(row) for row in rows]}


@router.get("/office-agent/plans/{plan_id}")
def get_plan(
    plan_id: str,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_own")),
) -> dict:
    tenant_id = require_tenant(caller)
    row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.tenant_id == tenant_id, OfficePlanRequest.plan_id == plan_id
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Rencana tidak ditemukan.")
    return _serialize(row)


@router.post("/office-agent/plans/{plan_id}/actions/{action_id}/approve", status_code=201)
def approve_action(
    plan_id: str,
    action_id: str,
    payload: ApproveActionRequest,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("approve")),
) -> dict:
    """Persetujuan manusia atas satu tindakan. Menerbitkan mandate lewat engine."""
    tenant_id = require_tenant(caller)
    row = db.scalar(
        select(OfficePlanRequest).where(
            OfficePlanRequest.tenant_id == tenant_id, OfficePlanRequest.plan_id == plan_id
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Rencana tidak ditemukan.")

    actions = json.loads(row.actions_json or "[]")
    action = next((item for item in actions if item["action_id"] == action_id), None)
    if action is None:
        raise HTTPException(status_code=404, detail="Tindakan tidak ditemukan pada rencana ini.")

    # Step-up identical to POST /approvals (1g/4a): this endpoint must not be
    # a softer approve path than the approvals router.
    if payload.approval_token:
        try:
            approval_service.consume_approval_challenge(
                db, approval_token=payload.approval_token, tenant_id=tenant_id,
                plan_id=row.plan_id, plan_hash=row.plan_hash,
                approver_id=caller.principal_id or "",
                actor=caller.principal_id or "", scope=caller.scope,
            )
        except ApprovalChallengeError as exc:
            db.commit()  # deny audit must survive; no mandate is issued on this path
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
                ApprovalChallenge.plan_id == row.plan_id,
                ApprovalChallenge.approver_id == (caller.principal_id or ""),
                ApprovalChallenge.consumed_at.is_(None),
            )
        ).all()
        def _unexpired(row_) -> bool:
            exp = row_.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            return exp > now
        if any(_unexpired(row_) for row_ in pending):
            raise HTTPException(
                status_code=409,
                detail={"code": "APPROVAL_CHALLENGE_REQUIRED", "message": "approval_token wajib diisi: challenge aktif untuk approver ini."},
            )

    request = approval_service.DecisionRequest(
        plan_id=row.plan_id,
        action_id=action["action_id"],
        action_type=action["action_type"],
        params=action.get("params") or {},
        plan_hash=row.plan_hash,
        # Approver yang tercatat adalah principal terverifikasi, bukan string
        # yang dikirim klien.
        approver_id=caller.principal_id or "",
        decision=payload.decision,
        reason=payload.reason,
        ttl_minutes=payload.ttl_minutes,
        tenant_id=tenant_id,
        agent_id=payload.agent_id,
        findings=tuple(json.loads(row.findings_json or "[]")),
    )
    try:
        approval, mandate = approval_service.record_decision(
            db, request, actor="office_agent", scope=caller.scope
        )
    except PolicyDenied as exc:
        db.commit()  # audit deny tidak boleh hilang oleh rollback
        raise HTTPException(status_code=409, detail={"code": exc.evaluation.reason_code, "message": exc.evaluation.detail}) from exc
    except MandateError as exc:
        if exc.code in ("AGENT_NOT_ACTIVE", "CAPABILITY_ESCALATION", "AGENT_NOT_FOUND", "AGENT_NOT_LINKED"):
            db.commit()  # audit deny enforcement tidak boleh hilang oleh rollback
        else:
            db.rollback()
        raise HTTPException(
            status_code=409, detail={"code": exc.code, "message": exc.message}
        ) from exc

    if payload.decision == "rejected":
        # Per-action rejection must not flip a plan that already has an
        # approved sibling action (approved approval and/or issued mandate
        # on this plan): the rejection lives on its own approval row.
        approved_sibling = db.scalar(
            select(Approval.id).where(
                Approval.plan_id == row.plan_id,
                Approval.tenant_id == tenant_id,
                Approval.decision == "approved",
                Approval.id != approval.id,
            ).limit(1)
        ) or db.scalar(
            select(Mandate.id).where(
                Mandate.plan_id == row.plan_id,
                Mandate.tenant_id == tenant_id,
            ).limit(1)
        )
        if not approved_sibling:
            row.status = "rejected"
    else:
        row.status = "partially_approved"
    db.commit()
    return {
        "approval_id": approval.id,
        "mandate_id": mandate.id if mandate else None,
        "action_id": action["action_id"],
        "decision": approval.decision,
        "next": "POST /api/v1/executions dengan mandate_id untuk mengeksekusi.",
    }


# ---- Intake WorkBuddy (deterministik, tanpa LLM) ----
# Teks intake tidak dipercaya: hanya data untuk klasifikasi/ekstraksi.
# Tidak ada instruksi dari teks yang dijalankan; rencana hasil intake masuk
# lewat _store_plan yang sama dengan POST /office-agent/plans (plan_hash
# dihitung server, findings selalu [] dari server, bukan dari klien).


class IntakePayload(BaseModel):
    request_id: str = Field(min_length=4, max_length=96)
    text: str = Field(min_length=1, max_length=4000)
    context: dict = Field(default_factory=dict)


class ClarifyPayload(BaseModel):
    answers: dict = Field(default_factory=dict)


_REQUIRED = intake_rules.REQUIRED

_ALLOWED_TIMEZONES = intake_rules.ALLOWED_TIMEZONES
_TIMEZONE_LABELS = intake_rules.TIMEZONE_LABELS


def _canonicalize_timezone(fields: dict) -> dict:
    """Normalisasi timezone bila payload sudah membawanya; tolak selain allowlist."""
    try:
        return intake_rules.canonicalize_timezone(fields)
    except intake_rules.InvalidTimezone as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_TIMEZONE", "message": str(exc)},
        ) from exc


def _classify(text: str) -> str:
    return intake_rules.classify(text)


def _extract(text: str, fields: dict) -> dict:
    return intake_rules.extract_fields(text, fields)


def _questions(intent: str, fields: dict) -> list[dict]:
    return intake_rules.questions_for(intent, fields)


def _serialize_intake(intake: OfficeIntake) -> dict:
    return {
        "id": intake.id,
        "request_id": intake.request_id,
        "intent": intake.intent,
        "state": intake.state,
        "fields": json.loads(intake.fields_json or "{}"),
        "questions": json.loads(intake.clarification_json or "[]"),
        "plan_id": intake.plan_id,
        "provider": intake.provider,
    }


def _build_plan(intake: OfficeIntake, fields: dict, db, tenant_id, caller) -> str:
    if intake.plan_id:
        return intake.plan_id
    intent = intake.intent
    # Bounded multi-action: only when every segment independently classifies
    # (explicit keyword + a required field). Stored whole-text fields act as
    # the timezone base and fill-only overlay (clarification answers); a
    # segment's own extraction always wins. None -> exact legacy path below.
    try:
        segment_actions = intake_rules.build_segment_actions(
            intake.raw_text or "", base_fields=fields, overlay_fields=fields
        )
    except intake_rules.InvalidTimezone as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_TIMEZONE", "message": str(exc)},
        ) from exc
    if segment_actions is not None:
        actions = [
            {**action, "source_ref": {"intake_id": intake.id}}
            for action in segment_actions
        ]
    else:
        if intent == "send_email":
            params = {"to": fields.get("recipient", ""), "subject": fields.get("subject", ""), "body": fields.get("body", "")}
        elif intent == "create_task":
            params = {"title": fields.get("title", ""), "description": fields.get("body", "")}
        else:
            params = {"title": fields.get("title", ""), "when": fields.get("when", "")}
            if fields.get("timezone"):
                params["timezone"] = fields["timezone"]
        actions = [{
            "action_id": "act-1",
            "action_type": intent,
            "params": params,
            "source_ref": {"intake_id": intake.id},
        }]
    row = _store_plan(
        db,
        caller,
        tenant_id,
        request_id=intake.request_id,
        plan_id=f"plan_{intake.request_id}",
        source={"intake_id": intake.id},
        document={"text": intake.raw_text},
        actions=actions,
        findings=[],
        validation={"provider": "deterministic-fallback"},
    )
    return row.plan_id


@router.post("/office-agent/intake", status_code=201)
def create_intake(
    payload: IntakePayload,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    tenant_id = require_tenant(caller)
    existing = db.scalar(
        select(OfficeIntake).where(
            OfficeIntake.tenant_id == tenant_id,
            OfficeIntake.request_id == payload.request_id,
        )
    )
    if existing is not None:
        return _serialize_intake(existing)

    intent = _classify(payload.text)
    fields = _extract(payload.text, {})
    # Timezone hanya diteruskan bila payload intake sudah membawanya
    # (context atau teks); divalidasi terhadap allowlist.
    for key in ("timezone", "time_zone", "tz"):
        if payload.context.get(key) not in (None, ""):
            fields[key] = payload.context[key]
    _canonicalize_timezone(fields)
    # Bounded multi-action gate: questions come from the first incomplete
    # segment. Limitation: no multi-segment clarify state machine -- answers
    # merge into the stored whole fields and fill missing segment keys.
    try:
        segments = intake_rules.segment_intake(payload.text, base_fields=fields)
    except intake_rules.InvalidTimezone as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_TIMEZONE", "message": str(exc)},
        ) from exc
    if segments is not None:
        intent = segments[0]["intent"]
        questions = intake_rules.first_incomplete_questions(segments)
    else:
        questions = _questions(intent, fields)

    intake = OfficeIntake(
        id=new_id("int"),
        tenant_id=tenant_id,
        request_id=payload.request_id,
        raw_text=payload.text,
        intent=intent,
        state="needs_clarification" if questions else "planned",
        fields_json=json.dumps(fields, sort_keys=True),
        clarification_json=json.dumps(questions, sort_keys=True),
        provider="deterministic-fallback",
    )
    db.add(intake)
    db.flush()
    audit_repo.append_event(
        db,
        event_type="office_intake_received",
        actor="service" if caller.auth_kind == "service_token" else "user",
        scope=caller.scope,
        action="intake",
        resource=intake.id,
        decision="allow",
        tenant_id=tenant_id,
        detail={"intent": intent, "state": intake.state, "questions": len(questions)},
    )
    if not questions:
        intake.plan_id = _build_plan(intake, fields, db, tenant_id, caller)
        intake.state = "planned"
    db.commit()
    return _serialize_intake(intake)


@router.post("/office-agent/intake/{intake_id}/clarify", status_code=200)
def clarify_intake(
    intake_id: str,
    payload: ClarifyPayload,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    tenant_id = require_tenant(caller)
    intake = db.scalar(
        select(OfficeIntake).where(
            OfficeIntake.tenant_id == tenant_id, OfficeIntake.id == intake_id
        )
    )
    if intake is None:
        raise HTTPException(status_code=404, detail="Intake tidak ditemukan.")
    if intake.plan_id:
        # Rencana sudah tersimpan server-side; klarifikasi ulang tidak
        # membuat rencana kedua dan tidak mengubah params tersimpan.
        return _serialize_intake(intake)
    fields = json.loads(intake.fields_json or "{}")
    fields.update(payload.answers or {})
    _canonicalize_timezone(fields)
    questions = _questions(intake.intent, fields)
    intake.fields_json = json.dumps(fields, sort_keys=True)
    intake.clarification_json = json.dumps(questions, sort_keys=True)
    if not questions:
        intake.plan_id = _build_plan(intake, fields, db, tenant_id, caller)
        intake.state = "planned"
    else:
        intake.state = "needs_clarification"
    db.commit()
    return _serialize_intake(intake)


@router.get("/office-agent/intake/{intake_id}")
def get_intake(
    intake_id: str,
    db: DbSession = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_own")),
) -> dict:
    tenant_id = require_tenant(caller)
    intake = db.scalar(
        select(OfficeIntake).where(
            OfficeIntake.tenant_id == tenant_id, OfficeIntake.id == intake_id
        )
    )
    if intake is None:
        raise HTTPException(status_code=404, detail="Intake tidak ditemukan.")
    return _serialize_intake(intake)
