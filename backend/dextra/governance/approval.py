"""Perekaman keputusan approval dan penerbitan mandate.

Satu implementasi untuk dua pemanggil: endpoint `/approvals` dan jalur Office
Agent. Kalau keduanya menulis sendiri-sendiri, cepat atau lambat satu jalur lupa
menulis audit atau lupa meneruskan `tenant_id` — dan persetujuan yang tidak
tercatat adalah persetujuan yang tidak bisa dipertanggungjawabkan.
"""
from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database.base import new_id
from ..models.governance import Approval, Mandate, PolicyEvaluation
from ..models.office import OfficePlanRequest
from ..repositories import audit as audit_repo
from . import mandate as mandate_service
from . import policy as policy_engine
from .mandate import MandateError


class PolicyDenied(Exception):
    # Pemanggil wajib commit audit sebelum 409; jangan rollback event ini.
    def __init__(self, evaluation: PolicyEvaluation) -> None:
        super().__init__(evaluation.detail)
        self.evaluation = evaluation


@dataclass(frozen=True)
class DecisionRequest:
    plan_id: str
    action_id: str
    action_type: str
    params: dict
    plan_hash: str
    approver_id: str
    decision: str
    reason: str = ""
    ttl_minutes: int = 30
    tenant_id: str | None = None
    findings: tuple[dict, ...] = ()


EMAIL_ACTIONS = frozenset({"send_email", "email"})
CALENDAR_ACTIONS = frozenset({"create_calendar_event", "calendar"})
TASK_ACTIONS = frozenset({"create_task", "task"})
POLICY_INPUT_INCOMPLETE = "POLICY_INPUT_INCOMPLETE"


def _recipients_from_params(params: dict) -> tuple[str, ...]:
    raw = params.get("recipients", params.get("to"))
    if raw is None:
        return ()
    items = [raw] if isinstance(raw, str) else list(raw) if isinstance(raw, (list, tuple)) else []
    out = []
    for item in items:
        if isinstance(item, str):
            out.extend(part.strip() for part in item.replace(";", ",").split(",") if part.strip())
    return tuple(out)


def _parse_at(params: dict) -> datetime | None:
    for key in ("at", "start", "time"):
        raw = params.get(key)
        if isinstance(raw, datetime):
            return raw
        if isinstance(raw, str) and raw.strip():
            try:
                return datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
            except ValueError:
                return None
    return None


def _contains_injection(findings: tuple[dict, ...]) -> bool:
    for f in findings:
        if not isinstance(f, dict):
            continue
        if f.get("contains_injection") is True:
            return True
        if "INJECT" in str(f.get("code") or f.get("type") or "").upper():
            return True
        if str(f.get("severity") or "").lower() == "injection":
            return True
    return False


def plan_input_for_action(action_type, params, findings):
    normalized = (action_type or "").lower()
    recipients = _recipients_from_params(params)
    at = _parse_at(params)
    allowed_raw = params.get("allowed_recipients")
    allowed = tuple(str(i) for i in allowed_raw if isinstance(i, str)) if isinstance(allowed_raw, (list, tuple)) else ()
    cand = params.get("recipient_candidates")
    unknowns = []
    if normalized in EMAIL_ACTIONS and not recipients:
        unknowns.append("MISSING_RECIPIENTS")
    elif normalized in CALENDAR_ACTIONS and at is None:
        unknowns.append("MISSING_OR_INVALID_TIME")
    elif normalized not in TASK_ACTIONS and normalized not in EMAIL_ACTIONS and normalized not in CALENDAR_ACTIONS:
        unknowns.append("UNKNOWN_ACTION_TYPE")
    plan = policy_engine.PlanInput(
        action_type=normalized, recipients=recipients, allowed_recipients=allowed,
        recipient_candidates=cand if isinstance(cand, int) and not isinstance(cand, bool) else 1,
        at=at, recipient_count=len(recipients) or 1, contains_injection=_contains_injection(findings),
    )
    return plan, tuple(unknowns)


def _record_policy_evaluation(db, *, request, plan, unknowns):
    result = policy_engine.evaluate(plan)
    decision, reason_code, detail = result.decision, result.reason_code, result.detail
    if unknowns:
        decision, reason_code = policy_engine.REVIEW, POLICY_INPUT_INCOMPLETE
        detail = "Data untuk evaluasi tidak lengkap: " + ", ".join(unknowns)
    row = PolicyEvaluation(
        id=new_id("pev"), plan_id=request.plan_id, tenant_id=request.tenant_id,
        policy_slug="approval-path", decision=decision, reason_code=reason_code, detail=detail,
    )
    db.add(row)
    db.flush()
    return row


def _reject_self_approval(db, request) -> None:
    if not request.approver_id:
        return
    stmt = select(OfficePlanRequest).where(OfficePlanRequest.plan_id == request.plan_id)
    if request.tenant_id:
        stmt = stmt.where(OfficePlanRequest.tenant_id == request.tenant_id)
    row = db.scalar(stmt)
    if row is None:
        return
    creator = row.created_by_user_id or row.created_by_service_account_id
    if creator and creator == request.approver_id:
        raise MandateError("SELF_APPROVAL_DENIED", "Pembuat rencana tidak boleh menyetujui rencananya sendiri.")


def record_decision(
    db: Session,
    request: DecisionRequest,
    *,
    actor: str = "dashboard",
    scope: str = "ops",
) -> tuple[Approval, Mandate | None]:
    if not request.tenant_id:
        raise MandateError("TENANT_REQUIRED", "Tenant wajib diisi untuk approval.")
    _reject_self_approval(db, request)
    if request.decision == "approved":
        plan, unknowns = plan_input_for_action(request.action_type, request.params, request.findings)
        policy_row = _record_policy_evaluation(db, request=request, plan=plan, unknowns=unknowns)
        if policy_row.decision == policy_engine.DENY:
            audit_repo.append_event(
                db, event_type="action_blocked", actor=actor, scope=scope,
                action="approval_policy", resource=request.plan_id, decision="deny",
                plan_id=request.plan_id, tenant_id=request.tenant_id,
                detail={"code": policy_row.reason_code, "message": policy_row.detail,
                        "policy_evaluation_id": policy_row.id, "action_id": request.action_id,
                        "action_type": request.action_type},
            )
            raise PolicyDenied(policy_row)

    approval = Approval(
        # Suffix acak: stempel waktu saja tidak unik — dua approval bisa masuk di
        # detik yang sama, dan tabrakan primary key akan menggagalkan keputusan
        # yang sah.
        id=f"apr_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}_{secrets.token_hex(4)}",
        plan_id=request.plan_id,
        tenant_id=request.tenant_id,
        approver_id=request.approver_id,
        decision=request.decision,
        reason=request.reason,
        decided_at=datetime.now(timezone.utc),
    )
    db.add(approval)
    db.flush()

    audit_repo.append_event(
        db,
        event_type="approval_recorded",
        actor=actor,
        scope=scope,
        action="submit_approval",
        resource=request.plan_id,
        decision=request.decision,
        plan_id=request.plan_id,
        tenant_id=request.tenant_id,
        detail={"approval_id": approval.id, "approver_id": request.approver_id},
    )

    mandate: Mandate | None = None
    if request.decision == "approved":
        try:
            mandate = mandate_service.issue(
                db,
                mandate_service.IssueRequest(
                    plan_id=request.plan_id,
                    approval_id=approval.id,
                    action_id=request.action_id,
                    action_type=request.action_type,
                    params=request.params,
                    plan_hash=request.plan_hash,
                    ttl_minutes=request.ttl_minutes,
                    tenant_id=request.tenant_id,
                ),
            )
        except MandateError:
            # Rollback dilakukan pemanggil: kegagalan penerbitan mandate harus
            # membatalkan approval yang baru ditulis, bukan menyisakannya.
            raise
        approval.mandate_id = mandate.id
        audit_repo.append_event(
            db,
            event_type="mandate_issued",
            actor=actor,
            scope=scope,
            action="issue_mandate",
            resource=mandate.id,
            decision="allow",
            plan_id=request.plan_id,
            mandate_id=mandate.id,
            tenant_id=request.tenant_id,
            detail={"via": "submit_approval", "approval_id": approval.id},
        )

    return approval, mandate
