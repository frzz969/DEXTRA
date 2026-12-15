"""Workforce: registri agen. Hanya empat spesialis yang benar-benar ditetapkan.

Setiap operasi tulis memakai `tenant_id` dari identitas pemanggil — tidak pernah
dari body. Agen tenant lain tidak bisa disentuh: pencarian selalu melewati
`scope_to_tenant`, sehingga hasilnya `None` dan berakhir 404 (bukan 403, yang
akan mengonfirmasi keberadaan agen itu).
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.base import new_id, utcnow
from ...database.session import get_db
from ...models.tasks import Task
from ...models.workforce import (
    AGENT_LIFECYCLE_STATUSES,
    MAX_DELEGATION_DEPTH,
    Agent,
    AgentAssignment,
    AgentCapability,
    Delegation,
    delegation_active,
    effective_lifecycle_status,
    find_reserved_agent_capabilities,
    is_legal_lifecycle_transition,
    validate_delegation,
)
from ...models.credentials import ServiceAccount
from ...repositories import audit as audit_repo

router = APIRouter(tags=["workforce"])

#: §8.4 — menambah slug di sini berarti menambah agen yang harus ada implementasinya.
SPECIALISTS = (
    "workforce-dispatcher",
    "executive-assistant",
    "administrative-officer",
    "adversarial-reviewer",
)

#: Status yang dikenal model. Nilai lain ditolak, bukan disimpan apa adanya:
#: status asing membuat filter UI diam-diam kosong.
AGENT_STATUSES = ("active", "idle", "busy", "disabled", "error")


class AgentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=64)
    capabilities: list[str] = Field(default_factory=list)
    status: str = "idle"
    service_account_id: str | None = Field(default=None, max_length=64)

class AgentUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=4000)
    status: str | None = None
    is_enabled: bool | None = None
    model_provider: str | None = Field(default=None, min_length=1, max_length=64)
    #: When sent, replaces the declared capability set (after the reserved
    #: guard). When omitted, declared capabilities are untouched.
    capabilities: list[str] | None = None
    #: Bind/unbind service-account identity. Omitted (None) leaves the current
    #: binding untouched; "" explicitly unlinks; an id must exist in-tenant.
    service_account_id: str | None = Field(default=None, max_length=64)


class LifecycleTransitionRequest(BaseModel):
    target_status: str = Field(min_length=1, max_length=16)


class DelegationCreate(BaseModel):
    child_agent_id: str = Field(min_length=1, max_length=64)
    capabilities: list[str] = Field(default_factory=list)
    resources: list[str] = Field(default_factory=list)
    expires_at: datetime


class DelegationRevoke(BaseModel):
    reason: str = Field(default="", max_length=1000)


def _reject_reserved_capabilities(capabilities) -> None:
    """HTTP-boundary guard only.

    Seed/internal creation writes AgentCapability rows directly and never
    passes through here, so seed flows (route_task, create_plan, ...) are
    unaffected; only capabilities declared over HTTP are rejected.
    """
    bad = find_reserved_agent_capabilities(capabilities)
    if bad:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "RESERVED_CAPABILITY_FORBIDDEN",
                "message": "Agen tidak boleh memegang capability istimewa: " + ", ".join(bad),
                "capabilities": list(bad),
            },
        )


def _replace_capabilities(db: Session, agent: Agent, capabilities: list[str]) -> None:
    _reject_reserved_capabilities(capabilities)
    for row in list(agent.capabilities):
        db.delete(row)
    db.flush()
    for cap in dict.fromkeys(capabilities):
        db.add(AgentCapability(id=new_id("cap"), agent_id=agent.id, capability=cap))


def _serialize(agent: Agent) -> dict:
    return {
        "id": agent.id,
        "slug": agent.slug,
        "name": agent.display_name,
        "display_name": agent.display_name,
        "role": agent.agent_type,
        "agent_type": agent.agent_type,
        "description": agent.description,
        "model_provider": agent.model_provider,
        "provider": agent.model_provider,
        "status": agent.status,
        #: Stored value as-is: NULL means a legacy row that predates the
        #: lifecycle column. No fabrication -- ``effective_lifecycle_status``
        #: (below) is the computed view transition checks use.
        "lifecycle_status": agent.lifecycle_status,
        "effective_lifecycle_status": effective_lifecycle_status(agent.lifecycle_status),
        "is_enabled": agent.is_enabled,
        "capabilities": sorted(c.capability for c in agent.capabilities),
        "versions": len(agent.versions),
        "tenant_id": agent.tenant_id,
        "service_account_id": getattr(agent, "service_account_id", None),
        #: Raw last beat only: NULL until the first heartbeat. Age is
        #: computed by consumers (dashboard), never fabricated here.
        "last_heartbeat_at": agent.last_heartbeat_at.isoformat() if getattr(agent, "last_heartbeat_at", None) else None,
        "created_at": agent.created_at.isoformat() if agent.created_at else None,
        "updated_at": agent.updated_at.isoformat() if agent.updated_at else None,
    }


def _validate_service_account(db: Session, tenant_id: str | None, service_account_id: str) -> None:
    """Service account must exist in the caller's tenant. Other-tenant and
    unknown ids are indistinguishable: 404, following _resolve."""
    account = db.get(ServiceAccount, service_account_id)
    if account is None or account.tenant_id != tenant_id:
        raise HTTPException(
            status_code=404,
            detail={"code": "SERVICE_ACCOUNT_NOT_FOUND", "message": "Service account tidak ditemukan di tenant pemanggil."},
        )


def _assert_service_account_available(
    db: Session, tenant_id: str | None, service_account_id: str, exclude_agent_id: str | None = None
) -> None:
    """One agent per service account per tenant (1:1 binding, AGENTS.md §4).

    A second agent in the same tenant already linked to this account is a
    conflict (409), following the lifecycle endpoint's error shape. The
    account id itself is not echoed back beyond what the caller sent.
    """
    statement = select(Agent).where(
        Agent.tenant_id == tenant_id,
        Agent.service_account_id == service_account_id,
    )
    if exclude_agent_id is not None:
        statement = statement.where(Agent.id != exclude_agent_id)
    if db.scalar(statement) is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "SERVICE_ACCOUNT_ALREADY_LINKED",
                "message": "Service account sudah terikat ke agen lain di tenant ini.",
            },
        )


def _apply_service_account(db: Session, agent: Agent, tenant_id: str | None, value: str | None) -> None:
    if value is None:
        return
    if value == "":
        agent.service_account_id = None
        return
    _validate_service_account(db, tenant_id, value)
    _assert_service_account_available(db, tenant_id, value, exclude_agent_id=agent.id)
    agent.service_account_id = value


def _audit_service_account_change(
    db: Session, agent: Agent, caller: CallerContext, before: str | None, after: str | None
) -> None:
    """Audit link/unlink/relink in the same commit as the PATCH (lifecycle pattern)."""
    if before == after:
        return
    linked = after is not None
    audit_repo.append_event(
        db,
        event_type="agent_service_account_linked" if linked else "agent_service_account_unlinked",
        actor=_actor(caller),
        scope=caller.scope,
        action="link_service_account" if linked else "unlink_service_account",
        resource=agent.id,
        decision="allow",
        tenant_id=caller.tenant_id,
        detail={
            "agent_id": agent.id,
            "slug": agent.slug,
            "from_service_account_id": before,
            "to_service_account_id": after,
        },
    )


def _resolve(db: Session, slug: str, caller: CallerContext) -> Agent:
    """Ambil agen milik tenant pemanggil.

    Pemanggil tanpa tenant mendapat `false()` dari `scope_to_tenant`, jadi hasilnya
    selalu `None` — bukan agen pertama yang kebetulan cocok.
    """
    agent = db.scalar(scope_to_tenant(select(Agent).where(Agent.slug == slug), Agent, caller))
    if agent is None:
        raise HTTPException(status_code=404, detail="Agen tidak ditemukan.")
    return agent


@router.get("/agents")
def list_agents(
    db: Session = Depends(get_db),
    #: Roster is the tenant directory every role legitimately reads; `view_own`
    #: is the minimal capability held by all roles (incl. `viewer`, which lacks
    #: `view_all`). Tenant scoping still bounds rows via `scope_to_tenant`.
    caller: CallerContext = Depends(require_capability("view_own")),
) -> dict:
    #: Tenantless caller mendapat query false() dari scope_to_tenant — kosong,
    #: bukan semua agent. Slug yang sama boleh ada di dua tenant (komposit).
    statement = scope_to_tenant(select(Agent), Agent, caller)
    agents = db.scalars(statement.order_by(Agent.slug)).all()
    return {
        "items": [_serialize(a) for a in agents],
        "expected_specialists": list(SPECIALISTS),
        #: Agen di luar empat spesialis dilaporkan, bukan disembunyikan.
        "unexpected": [a.slug for a in agents if a.slug not in SPECIALISTS],
    }


@router.get("/agents/{slug}")
def get_agent(
    slug: str,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("view_own")),
) -> dict:
    return _serialize(_resolve(db, slug, caller))


@router.patch("/agents/{slug}")
def update_agent(
    slug: str,
    payload: AgentUpdate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    #: Tenant eksplisit: endpoint tulis tidak masuk akal tanpa identitas ber-tenant.
    require_tenant(caller)
    agent = _resolve(db, slug, caller)

    if payload.status is not None and payload.status not in AGENT_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"Status agen tidak dikenal. Pilihan: {', '.join(AGENT_STATUSES)}.",
        )

    for name in ("display_name", "description", "status", "is_enabled", "model_provider"):
        value = getattr(payload, name)
        if value is not None:
            setattr(agent, name, value)
    if payload.capabilities is not None:
        _replace_capabilities(db, agent, payload.capabilities)
    service_account_before = agent.service_account_id
    _apply_service_account(db, agent, caller.tenant_id, payload.service_account_id)
    _audit_service_account_change(
        db, agent, caller, service_account_before, agent.service_account_id
    )

    db.commit()
    db.refresh(agent)
    return _serialize(agent)


@router.delete("/agents/{slug}")
def delete_agent(
    slug: str,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    require_tenant(caller)
    agent = _resolve(db, slug, caller)
    agent_id = agent.id

    #: Bersihkan rujukan sebelum agen dihapus. Di PostgreSQL FK menangani ini,
    #: tetapi SQLite tidak menegakkan FK secara default — tanpa langkah ini
    #: penugasan dan `assigned_agent_id` menjadi yatim di salah satu dialek.
    for assignment in db.scalars(
        select(AgentAssignment).where(AgentAssignment.agent_id == agent_id)
    ).all():
        db.delete(assignment)
    for task in db.scalars(select(Task).where(Task.assigned_agent_id == agent_id)).all():
        task.assigned_agent_id = None

    db.delete(agent)
    db.commit()
    return {"deleted": True, "slug": slug, "id": agent_id}


def _resolve_by_id(db, agent_id, caller):
    agent = db.scalar(scope_to_tenant(select(Agent).where(Agent.id == agent_id), Agent, caller))
    if agent is None:
        raise HTTPException(status_code=404, detail="Agen tidak ditemukan.")
    return agent


@router.post("/agents", status_code=201)
def create_agent(
    payload: AgentCreate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    require_tenant(caller)
    tenant_id = require_tenant(caller)
    if payload.status not in AGENT_STATUSES:
        raise HTTPException(status_code=422, detail="Status agen tidak dikenal.")
    _reject_reserved_capabilities(payload.capabilities)
    if payload.service_account_id:
        _validate_service_account(db, tenant_id, payload.service_account_id)
        _assert_service_account_available(db, tenant_id, payload.service_account_id)
    slug = payload.name.lower().replace(" ", "-")
    agent = Agent(
        id=new_id("agt"),
        tenant_id=tenant_id,
        slug=slug,
        display_name=payload.name,
        agent_type=payload.role,
        status=payload.status,
        #: New agents enter the registry unverified; declared != granted.
        lifecycle_status="REGISTERED",
        service_account_id=payload.service_account_id or None,
    )
    db.add(agent)
    db.flush()
    for cap in payload.capabilities:
        db.add(AgentCapability(id=new_id("cap"), agent_id=agent.id, capability=cap))
    db.commit()
    db.refresh(agent)
    return _serialize(agent)


@router.patch("/agents/{agent_id}")
def update_agent_by_id(
    agent_id: str,
    payload: AgentUpdate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    require_tenant(caller)
    agent = _resolve_by_id(db, agent_id, caller)
    if payload.status is not None and payload.status not in AGENT_STATUSES:
        raise HTTPException(status_code=422, detail="Status agen tidak dikenal.")
    for name in ("display_name", "description", "status", "is_enabled", "model_provider"):
        value = getattr(payload, name)
        if value is not None:
            setattr(agent, name, value)
    if payload.capabilities is not None:
        _replace_capabilities(db, agent, payload.capabilities)
    service_account_before = agent.service_account_id
    _apply_service_account(db, agent, caller.tenant_id, payload.service_account_id)
    _audit_service_account_change(
        db, agent, caller, service_account_before, agent.service_account_id
    )
    db.commit()
    db.refresh(agent)
    return _serialize(agent)


@router.post("/agents/{agent_id}/lifecycle")
def transition_agent_lifecycle(
    agent_id: str,
    payload: LifecycleTransitionRequest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    """Move an agent along REGISTERED->VERIFIED->ACTIVE->SUSPENDED->DEPRECATED->REVOKED.

    Only administrators (``manage_integrations``) may transition; every
    attempt, allow or deny, is audited with the real caller as actor.
    """
    require_tenant(caller)
    agent = _resolve_by_id(db, agent_id, caller)
    actor = caller.principal_id or ("service" if caller.auth_kind == "service_token" else "user")
    target = payload.target_status.strip().upper()
    current_effective = effective_lifecycle_status(agent.lifecycle_status)
    detail = {"from": current_effective, "stored_from": agent.lifecycle_status, "to": target, "slug": agent.slug}

    def _audit(decision: str, extra: dict) -> None:
        audit_repo.append_event(
            db,
            event_type="agent_lifecycle_transition",
            actor=actor,
            scope=caller.scope,
            action="transition_agent_lifecycle",
            resource=agent.id,
            decision=decision,
            tenant_id=caller.tenant_id,
            detail={**detail, **extra},
        )

    if target not in AGENT_LIFECYCLE_STATUSES:
        _audit("deny", {"code": "UNKNOWN_LIFECYCLE_STATUS"})
        db.commit()  #: deny-audit must survive the error raise
        raise HTTPException(
            status_code=422,
            detail={
                "code": "UNKNOWN_LIFECYCLE_STATUS",
                "message": "Status lifecycle tidak dikenal. Pilihan: " + ", ".join(AGENT_LIFECYCLE_STATUSES),
                "from": current_effective,
                "to": target,
            },
        )
    if not is_legal_lifecycle_transition(agent.lifecycle_status, target):
        _audit("deny", {"code": "ILLEGAL_LIFECYCLE_TRANSITION"})
        db.commit()  #: deny-audit must survive the error raise
        raise HTTPException(
            status_code=409,
            detail={
                "code": "ILLEGAL_LIFECYCLE_TRANSITION",
                "message": f"Transisi lifecycle {current_effective} -> {target} tidak diizinkan.",
                "from": current_effective,
                "to": target,
            },
        )

    agent.lifecycle_status = target
    _audit("allow", {})
    db.commit()
    db.refresh(agent)
    return _serialize(agent)


def _json_list(value) -> list:
    if value is None:
        return []
    if isinstance(value, list):
        return list(value)
    try:
        parsed = json.loads(value)
    except (TypeError, ValueError):
        return []
    return list(parsed) if isinstance(parsed, list) else []


def _serialize_delegation(row: Delegation, now: datetime | None = None) -> dict:
    return {
        "id": row.id,
        "tenant_id": row.tenant_id,
        "parent_agent_id": row.parent_agent_id,
        "child_agent_id": row.child_agent_id,
        "capabilities": _json_list(row.capabilities_json),
        "resources": _json_list(row.resources_json),
        "delegation_depth": row.delegation_depth,
        "expires_at": row.expires_at.isoformat() if row.expires_at else None,
        "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
        "revoke_reason": row.revoke_reason or "",
        "created_by": row.created_by,
        "is_active": delegation_active(
            {"expires_at": row.expires_at, "revoked_at": row.revoked_at}, now or utcnow()
        ),
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


@router.post("/agents/{agent_id}/heartbeat")
def record_agent_heartbeat(
    agent_id: str,
    db: Session = Depends(get_db),
    #: Heartbeat uses a bespoke check below (linked service account OR
    #: manage_integrations), so the capability dependency cannot gate it;
    #: plain authentication via get_caller still applies (default deny).
    caller: CallerContext = Depends(get_caller),
) -> dict:
    """Record an agent heartbeat: sets ``last_heartbeat_at = now``.

    Authorized callers: the agent's own linked service-account token
    (``auth_kind == "service_token"`` and ``principal_id`` ==
    ``agent.service_account_id``), or any caller holding
    ``manage_integrations`` (admin session). Anyone else gets 403.
    Tenant-scoped via ``_resolve_by_id`` (other-tenant agents are 404).
    Deliberately NOT audited per beat: heartbeats are frequent health
    signals, and an audit row per beat would flood the hash chain; the
    timestamp itself is the observable record.
    """
    require_tenant(caller)
    if caller.pending_mfa:
        raise HTTPException(status_code=403, detail="Verifikasi MFA diperlukan sebelum melanjutkan.")
    agent = _resolve_by_id(db, agent_id, caller)
    is_linked_token = (
        caller.auth_kind == "service_token"
        and agent.service_account_id is not None
        and caller.principal_id == agent.service_account_id
    )
    if not is_linked_token and not caller.can("manage_integrations"):
        raise HTTPException(
            status_code=403,
            detail={
                "code": "HEARTBEAT_FORBIDDEN",
                "message": "Heartbeat hanya boleh dikirim token service account agen ini atau pemegang manage_integrations.",
            },
        )
    agent.last_heartbeat_at = utcnow()
    db.commit()
    db.refresh(agent)
    return _serialize(agent)


def _actor(caller: CallerContext) -> str:
    return caller.principal_id or ("service" if caller.auth_kind == "service_token" else "user")


def _parent_delegation_context(db: Session, parent: Agent, caller: CallerContext):
    """(depth, expiry bound, granted capabilities) of grants that created ``parent``.

    A parent that is itself a delegate may only pass on what its own grant
    holds, and never past that grant's expiry. Every incoming grant counts
    (even revoked/expired) so a dead grant cannot be used to reset the chain.
    """
    statement = scope_to_tenant(
        select(Delegation).where(Delegation.child_agent_id == parent.id), Delegation, caller
    )
    incoming = db.scalars(statement).all()
    if not incoming:
        return 1, None, None
    depth = max(int(r.delegation_depth or 1) for r in incoming) + 1
    expiry = max(r.expires_at for r in incoming if r.expires_at is not None)
    # When several grants created the parent, only capabilities granted by
    # every binding grant are safe to pass on; intersect across grants that
    # share the deepest depth.
    deepest = [r for r in incoming if int(r.delegation_depth or 1) == depth - 1]
    granted = set(_json_list(deepest[0].capabilities_json))
    for row in deepest[1:]:
        granted &= set(_json_list(row.capabilities_json))
    return depth, expiry, granted


def _get_delegation(db: Session, parent: Agent, delegation_id: str, caller: CallerContext) -> Delegation:
    statement = scope_to_tenant(
        select(Delegation).where(
            Delegation.id == delegation_id, Delegation.parent_agent_id == parent.id
        ),
        Delegation,
        caller,
    )
    row = db.scalar(statement)
    if row is None:
        raise HTTPException(status_code=404, detail="Delegasi tidak ditemukan.")
    return row


@router.post("/agents/{parent_id}/delegations", status_code=201)
def create_delegation(
    parent_id: str,
    payload: DelegationCreate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    """Record a parent->child delegation: child caps subset of parent, bounded, revocable.

    Every attempt is audited; a deny commits its audit row before raising,
    following the lifecycle endpoint pattern.
    """
    tenant_id = require_tenant(caller)
    parent = _resolve_by_id(db, parent_id, caller)
    actor = _actor(caller)
    now = utcnow()
    expires_at = payload.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    depth, parent_expiry, granted = _parent_delegation_context(db, parent, caller)
    detail = {
        "parent_agent_id": parent.id,
        "child_agent_id": payload.child_agent_id,
        "capabilities": list(payload.capabilities),
        "resources": list(payload.resources),
        "expires_at": expires_at.isoformat(),
        "delegation_depth": depth,
        "max_delegation_depth": MAX_DELEGATION_DEPTH,
    }

    def _audit(decision: str, extra: dict, resource: str = "") -> None:
        audit_repo.append_event(
            db,
            event_type="agent_delegation",
            actor=actor,
            scope=caller.scope,
            action="create_delegation",
            resource=resource or parent.id,
            decision=decision,
            tenant_id=caller.tenant_id,
            detail={**detail, **extra},
        )

    def _deny(status: int, code: str, message: str, extra: dict | None = None):
        _audit("deny", {"code": code, **(extra or {})})
        db.commit()  #: deny-audit must survive the error raise
        raise HTTPException(status_code=status, detail={"code": code, "message": message, **(extra or {})})

    if effective_lifecycle_status(parent.lifecycle_status) != "ACTIVE":
        _deny(409, "PARENT_NOT_ACTIVE", "Agen induk tidak berstatus ACTIVE efektif.")
    if payload.child_agent_id == parent.id:
        _deny(422, "SELF_DELEGATION", "Agen tidak dapat mendelegasikan ke dirinya sendiri.")
    child = db.scalar(
        scope_to_tenant(select(Agent).where(Agent.id == payload.child_agent_id), Agent, caller)
    )
    if child is None:
        _deny(404, "CHILD_NOT_FOUND", "Agen anak tidak ditemukan di tenant pemanggil.")
    if effective_lifecycle_status(child.lifecycle_status) != "ACTIVE":
        _deny(
            409, "CHILD_AGENT_NOT_ACTIVE", "Agen anak tidak berstatus ACTIVE efektif.",
            {"child_effective_lifecycle_status": effective_lifecycle_status(child.lifecycle_status)},
        )
    #: Parent capability set is its declared AgentCapability rows; a parent
    #: that is itself a delegate is further bounded by its incoming grant.
    parent_caps = {c.capability for c in parent.capabilities}
    if granted is not None:
        parent_caps &= granted
    codes = validate_delegation(
        parent_caps,
        payload.capabilities,
        parent_expiry,
        expires_at,
        depth,
        now=now,
    )
    if codes:
        _deny(
            422,
            codes[0],
            "Delegasi ditolak: " + ", ".join(codes),
            {"codes": list(codes)},
        )

    delegation_id = new_id("dlg")
    row = Delegation(
        id=delegation_id,
        tenant_id=tenant_id,
        parent_agent_id=parent.id,
        child_agent_id=child.id,
        capabilities_json=list(dict.fromkeys(payload.capabilities)),
        resources_json=list(dict.fromkeys(payload.resources)),
        delegation_depth=depth,
        expires_at=expires_at,
        created_by=actor,
    )
    db.add(row)
    _audit("allow", {}, resource=delegation_id)
    db.commit()
    db.refresh(row)
    return _serialize_delegation(row, now=now)


@router.post("/agents/{parent_id}/delegations/{delegation_id}/revoke")
def revoke_delegation(
    parent_id: str,
    delegation_id: str,
    payload: DelegationRevoke,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("manage_integrations")),
) -> dict:
    require_tenant(caller)
    parent = _resolve_by_id(db, parent_id, caller)
    row = _get_delegation(db, parent, delegation_id, caller)
    actor = _actor(caller)
    detail = {
        "parent_agent_id": parent.id,
        "child_agent_id": row.child_agent_id,
        "delegation_id": row.id,
        "reason": payload.reason,
    }

    def _audit(decision: str, extra: dict) -> None:
        audit_repo.append_event(
            db,
            event_type="agent_delegation",
            actor=actor,
            scope=caller.scope,
            action="revoke_delegation",
            resource=row.id,
            decision=decision,
            tenant_id=caller.tenant_id,
            detail={**detail, **extra},
        )

    if row.revoked_at is not None:
        _audit("deny", {"code": "ALREADY_REVOKED"})
        db.commit()  #: deny-audit must survive the error raise
        raise HTTPException(
            status_code=409,
            detail={"code": "ALREADY_REVOKED", "message": "Delegasi sudah dicabut."},
        )
    row.revoked_at = utcnow()
    row.revoke_reason = payload.reason
    _audit("allow", {})
    db.commit()
    db.refresh(row)
    return _serialize_delegation(row)


@router.get("/agents/{parent_id}/delegations")
def list_delegations(
    parent_id: str,
    child_agent_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
    #: Delegation linkage (parent->child, granted caps/resources) is sensitive:
    #: requires `view_all`, so `viewer` (view_own only) cannot read it.
    caller: CallerContext = Depends(require_capability("view_all")),
) -> dict:
    parent = _resolve_by_id(db, parent_id, caller)
    statement = scope_to_tenant(
        select(Delegation).where(Delegation.parent_agent_id == parent.id), Delegation, caller
    )
    if child_agent_id is not None:
        statement = statement.where(Delegation.child_agent_id == child_agent_id)
    rows = db.scalars(statement.order_by(Delegation.created_at.desc(), Delegation.id)).all()
    now = utcnow()
    return {"items": [_serialize_delegation(r, now=now) for r in rows]}
