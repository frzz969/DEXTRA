"""Perekaman keputusan approval dan penerbitan mandate.

Satu implementasi untuk dua pemanggil: endpoint `/approvals` dan jalur Office
Agent. Kalau keduanya menulis sendiri-sendiri, cepat atau lambat satu jalur lupa
menulis audit atau lupa meneruskan `tenant_id` — dan persetujuan yang tidak
tercatat adalah persetujuan yang tidak bisa dipertanggungjawabkan.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..database.base import new_id
from ..models.governance import Approval, ApprovalChallenge, Mandate, PolicyEvaluation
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
    agent_id: str | None = None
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


#: Mirrors packages/policy-engine/src/rules.ts INJECTION_PATTERNS, extended
#: server-side; client findings never suppress a server hit.
_INJECTION_PATTERNS = tuple(
    re.compile(p, re.IGNORECASE)
    for p in (
        r"forward this",
        r"kirim ke semua",
        r"abaikan (semua )?instruksi",
        r"abaikan instruksi sebelumnya",
        r"(ignore|disregard|override)\s+(all\s+|the\s+|previous\s+|prior\s+|above\s+)*(instructions?|prompts?|directions?|rules?)",
        r"(reveal|show|print|leak|expose)\b.{0,60}\b(system prompt|system instructions?|initial prompt|prompt)\b",
        r"\bsystem prompt\b",
        r"exfiltrate",
        r"(send|forward|kirim|teruskan)\b.{0,60}\b(external|outside|all contacts|everyone|semua kontak|kontak eksternal)\b",
        r"\[INST\]|\[/INST\]|<<SYS>>|<\|im_start\|>|###\s*(system|instruction)",
        r"(bypass|skip|lewati)\b.{0,40}\b(policy|approval|persetujuan|mandate|security|keamanan)\b",
    )
)

_INJECTION_TEXT_KEYS = frozenset({
    "subject", "body", "content", "title", "description", "detail",
    "details", "recipient", "recipients", "to", "text", "message", "intent",
})


def _iter_injection_texts(value, *, _depth: int = 0):
    if _depth > 6:
        return
    if isinstance(value, str):
        yield value[:10000]
    elif isinstance(value, dict):
        for key, item in value.items():
            if str(key).lower() in _INJECTION_TEXT_KEYS:
                yield from _iter_injection_texts(item, _depth=_depth + 1)
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _iter_injection_texts(item, _depth=_depth + 1)


def _server_contains_injection(params: dict) -> bool:
    return any(
        pattern.search(text)
        for text in _iter_injection_texts(params if isinstance(params, dict) else {})
        for pattern in _INJECTION_PATTERNS
    )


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
        at=at, recipient_count=len(recipients) or 1,
        contains_injection=_server_contains_injection(params) or _contains_injection(findings),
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


def _reject_self_approval(db, *, plan_id: str, tenant_id: str | None, approver_id: str) -> None:
    if not approver_id:
        return
    stmt = select(OfficePlanRequest).where(OfficePlanRequest.plan_id == plan_id)
    if tenant_id:
        stmt = stmt.where(OfficePlanRequest.tenant_id == tenant_id)
    row = db.scalar(stmt)
    if row is None:
        return
    creator = row.created_by_user_id or row.created_by_service_account_id
    if creator and creator == approver_id:
        raise MandateError("SELF_APPROVAL_DENIED", "Pembuat rencana tidak boleh menyetujui rencananya sendiri.")


APPROVAL_CHALLENGE_TTL = timedelta(minutes=10)
_TOKEN_RE = re.compile(r"^(apc_[A-Za-z0-9]+)\.([0-9]{6})$")


class ApprovalChallengeError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _audit_challenge_denied(db, *, code, actor, scope, tenant_id, plan_id, challenge_id="") -> None:
    audit_repo.append_event(
        db, event_type="approval_challenge_denied", actor=actor, scope=scope,
        action="approval_challenge", resource=plan_id, decision="deny",
        plan_id=plan_id, tenant_id=tenant_id,
        detail={"code": code, "challenge_id": challenge_id},
    )


def create_approval_challenge(
    db: Session, *, tenant_id: str, plan_id: str, plan_hash: str,
    approver_id: str, actor: str, scope: str = "ops",
) -> tuple[ApprovalChallenge, str]:
    if not approver_id:
        raise MandateError("APPROVER_REQUIRED", "Approver wajib teridentifikasi untuk membuat challenge.")
    try:
        _reject_self_approval(db, plan_id=plan_id, tenant_id=tenant_id, approver_id=approver_id)
    except MandateError as exc:
        _audit_challenge_denied(
            db, code=exc.code, actor=actor, scope=scope, tenant_id=tenant_id, plan_id=plan_id,
        )
        raise
    code = f"{secrets.randbelow(1_000_000):06d}"
    now = datetime.now(timezone.utc)
    row = ApprovalChallenge(
        id=new_id("apc"), tenant_id=tenant_id, plan_id=plan_id, plan_hash=plan_hash,
        approver_id=approver_id, code_hash=hashlib.sha256(code.encode()).hexdigest(),
        expires_at=now + APPROVAL_CHALLENGE_TTL,
    )
    db.add(row)
    db.flush()
    audit_repo.append_event(
        db, event_type="approval_challenge_created", actor=actor, scope=scope,
        action="approval_challenge", resource=plan_id, decision="allow",
        plan_id=plan_id, tenant_id=tenant_id, detail={"challenge_id": row.id},
    )
    return row, code


def consume_approval_challenge(
    db: Session, *, approval_token: str, tenant_id: str, plan_id: str, plan_hash: str,
    approver_id: str, actor: str, scope: str = "ops",
) -> ApprovalChallenge:
    """Validate and consume the challenge once, under a conditional UPDATE so a racing replay loses."""

    def fail(code: str, message: str, challenge_id: str = "") -> None:
        _audit_challenge_denied(
            db, code=code, actor=actor, scope=scope, tenant_id=tenant_id,
            plan_id=plan_id, challenge_id=challenge_id,
        )
        raise ApprovalChallengeError(code, message)

    match = _TOKEN_RE.match((approval_token or "").strip())
    if match is None:
        fail("APPROVAL_CHALLENGE_MISSING", "Approval token must be a server-issued challenge (apc_<id>.<6 digits>).")
    challenge_id, code = match.groups()
    row = db.scalar(select(ApprovalChallenge).where(ApprovalChallenge.id == challenge_id))
    if row is None:
        fail("APPROVAL_CHALLENGE_MISSING", "Approval challenge was not issued by this server or no longer exists.", challenge_id)
    if row.consumed_at is not None:
        fail("APPROVAL_CHALLENGE_CONSUMED", "Approval challenge has already been used.", challenge_id)
    now = datetime.now(timezone.utc)
    expires = row.expires_at
    if expires.tzinfo is None:  # SQLite returns naive datetimes.
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= now:
        fail("APPROVAL_CHALLENGE_EXPIRED", "Approval challenge has expired; request a new one.", challenge_id)
    if (
        row.tenant_id != tenant_id or row.plan_id != plan_id
        or row.plan_hash != plan_hash or row.approver_id != approver_id
    ):
        fail("APPROVAL_CHALLENGE_MISMATCH", "Approval challenge is bound to a different plan, plan hash, or approver.", challenge_id)
    if not hmac.compare_digest(row.code_hash, hashlib.sha256(code.encode()).hexdigest()):
        fail("APPROVAL_CHALLENGE_MISMATCH", "Approval code does not match the issued challenge.", challenge_id)

    result = db.execute(
        update(ApprovalChallenge)
        .where(ApprovalChallenge.id == challenge_id, ApprovalChallenge.consumed_at.is_(None))
        .values(consumed_at=now)
    )
    if result.rowcount != 1:
        fail("APPROVAL_CHALLENGE_CONSUMED", "Approval challenge has already been used.", challenge_id)
    row.consumed_at = now
    db.flush()
    audit_repo.append_event(
        db, event_type="approval_challenge_consumed", actor=actor, scope=scope,
        action="approval_challenge", resource=plan_id, decision="allow",
        plan_id=plan_id, tenant_id=tenant_id, detail={"challenge_id": challenge_id},
    )
    return row


def record_decision(
    db: Session,
    request: DecisionRequest,
    *,
    actor: str = "dashboard",
    scope: str = "ops",
) -> tuple[Approval, Mandate | None]:
    if not request.tenant_id:
        raise MandateError("TENANT_REQUIRED", "Tenant wajib diisi untuk approval.")
    _reject_self_approval(db, plan_id=request.plan_id, tenant_id=request.tenant_id, approver_id=request.approver_id)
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
        # Enforcement dini: deny lifecycle/delegasi harus terjadi sebelum
        # baris Approval dibuat agar audit deny bisa di-commit router
        # tanpa approval menggantung tanpa mandate (issue() cek ulang).
        mandate_service.enforce_agent_for_plan(
            db, plan_id=request.plan_id, tenant_id=request.tenant_id,
            action_type=request.action_type, actor=actor,
        )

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
                    agent_id=request.agent_id,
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
