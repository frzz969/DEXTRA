"""Workforce: registri agen yang benar-benar ditetapkan.

Hanya empat spesialis yang diakui (§8.4). Menambah baris di sini berarti
menambah agen yang harus benar-benar ada implementasinya — bukan sekadar
mengisi direktori.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Mapping

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..database.base import Base, IdMixin, TimestampMixin, new_id

#: Agent registry lifecycle (AGENTS.md section 4): REGISTERED -> VERIFIED ->
#: ACTIVE -> SUSPENDED -> DEPRECATED -> REVOKED. This is the governance
#: lifecycle, distinct from the operational ``status`` column (active|idle|
#: busy|disabled|error) which stays untouched for backward compatibility.
AGENT_LIFECYCLE_STATUSES = (
    "REGISTERED",
    "VERIFIED",
    "ACTIVE",
    "SUSPENDED",
    "DEPRECATED",
    "REVOKED",
)

#: Legal lifecycle transitions, mirroring ``SKILL_TRANSITIONS`` in
#: ``models/registry.py``. REVOKED is terminal: no way back, by design.
AGENT_LIFECYCLE_TRANSITIONS: dict[str, tuple[str, ...]] = {
    "REGISTERED": ("VERIFIED", "REVOKED"),
    "VERIFIED": ("ACTIVE", "REVOKED"),
    "ACTIVE": ("SUSPENDED", "DEPRECATED", "REVOKED"),
    "SUSPENDED": ("ACTIVE", "DEPRECATED", "REVOKED"),
    "DEPRECATED": ("REVOKED",),
    "REVOKED": (),
}

#: Capabilities an agent principal may never declare for itself. Same set as
#: ``RESERVED_SERVICE_CAPABILITIES`` for agent/worker service accounts
#: (``repositories/credentials.py``): governance powers reserved to verified
#: human sessions. Declared capabilities are never automatically granted;
#: this guard stops an agent row from even declaring them.
RESERVED_AGENT_CAPABILITIES = ("approve", "issue_mandate", "revoke_mandate")


def effective_lifecycle_status(stored: str | None) -> str:
    """Lifecycle status used for transition checks.

    ``NULL`` is the legacy state of rows created before the lifecycle column
    existed. Those rows were operational agents, so their effective status is
    ``ACTIVE`` -- but the stored value is never rewritten implicitly: the
    serializer emits the stored ``NULL`` as-is (no fabrication), and only this
    helper computes the effective value for transition legality.
    """
    if stored is None or stored == "":
        return "ACTIVE"
    return stored


def legal_lifecycle_targets(stored: str | None) -> tuple[str, ...]:
    """Legal next statuses from the effective status of ``stored``."""
    return AGENT_LIFECYCLE_TRANSITIONS.get(effective_lifecycle_status(stored), ())


def is_legal_lifecycle_transition(stored: str | None, target: str) -> bool:
    """Pure transition check: true iff ``target`` is reachable from ``stored``."""
    return target in legal_lifecycle_targets(stored)


def find_reserved_agent_capabilities(capabilities) -> tuple[str, ...]:
    """Declared capabilities intersecting ``RESERVED_AGENT_CAPABILITIES``."""
    declared = {str(c) for c in capabilities or ()}
    return tuple(c for c in RESERVED_AGENT_CAPABILITIES if c in declared)


#: Maximum parent->child delegation chain length (AGENTS.md section 4: no
#: privilege escalation via nesting). A root->child grant is depth 1; the
#: deepest legal grant is depth 3. Depth 4+ is rejected fail-closed.
MAX_DELEGATION_DEPTH = 3

#: Typed reason codes returned by ``validate_delegation``.
DELEGATION_RESERVED_CAPABILITY = "RESERVED_CAPABILITY_NOT_DELEGABLE"
DELEGATION_CAPABILITY_ESCALATION = "CAPABILITY_ESCALATION"
DELEGATION_DEPTH_EXCEEDED = "DELEGATION_DEPTH_EXCEEDED"
DELEGATION_INVALID_DEPTH = "INVALID_DELEGATION_DEPTH"
DELEGATION_EXPIRY_REQUIRED = "EXPIRY_REQUIRED"
DELEGATION_EXPIRY_EXCEEDS_PARENT = "EXPIRY_EXCEEDS_PARENT"
DELEGATION_EXPIRY_NOT_IN_FUTURE = "EXPIRY_NOT_IN_FUTURE"


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def is_subset(child_capabilities, parent_capabilities) -> bool:
    """True iff every child capability is held by the parent (fail-closed).

    A parent with no capabilities is the empty set, so only an empty child
    set is a subset.
    """
    return {str(c) for c in child_capabilities or ()} <= {str(c) for c in parent_capabilities or ()}


def _row_value(row, name: str):
    if isinstance(row, Mapping):
        return row.get(name)
    return getattr(row, name, None)


def delegation_active(row, now: datetime) -> bool:
    """True iff a delegation row (dict or object) is not revoked and not expired."""
    if _row_value(row, "revoked_at") is not None:
        return False
    expires_at = _as_utc(_row_value(row, "expires_at"))
    if expires_at is None:
        return True
    return expires_at > _as_utc(now)


def validate_delegation(
    parent_capabilities,
    child_capabilities,
    parent_expires_at: datetime | None,
    child_expires_at: datetime | None,
    depth: int,
    max_depth: int = MAX_DELEGATION_DEPTH,
    now: datetime | None = None,
) -> tuple[str, ...]:
    """Pure delegation check; empty tuple means legal.

    ``parent_expires_at`` is the expiry of the delegation that created the
    parent, or ``None`` when the parent is a root (not itself delegated).
    A child grant may never outlive it. Reserved capabilities are never
    delegable, even if the parent somehow holds them.
    """
    codes: list[str] = []
    child = {str(c) for c in child_capabilities or ()}
    if child & set(RESERVED_AGENT_CAPABILITIES):
        codes.append(DELEGATION_RESERVED_CAPABILITY)
    if not is_subset(child, parent_capabilities):
        codes.append(DELEGATION_CAPABILITY_ESCALATION)
    if not isinstance(depth, int) or isinstance(depth, bool) or depth < 1:
        codes.append(DELEGATION_INVALID_DEPTH)
    elif depth > max_depth:
        codes.append(DELEGATION_DEPTH_EXCEEDED)
    child_expiry = _as_utc(child_expires_at)
    if child_expiry is None:
        codes.append(DELEGATION_EXPIRY_REQUIRED)
    else:
        if now is not None and child_expiry <= _as_utc(now):
            codes.append(DELEGATION_EXPIRY_NOT_IN_FUTURE)
        parent_expiry = _as_utc(parent_expires_at)
        if parent_expiry is not None and child_expiry > parent_expiry:
            codes.append(DELEGATION_EXPIRY_EXCEEDS_PARENT)
    return tuple(codes)


class Agent(Base, IdMixin, TimestampMixin):
    __tablename__ = "agents"
    __table_args__ = (UniqueConstraint("tenant_id", "slug", name="agent_tenant_slug"),)

    tenant_id: Mapped[str | None] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True, index=True
    )
    #: Service-account identity bound 1:1 to this agent (AGENTS.md sec.4).
    #: Nullable: legacy/unlinked agents stay NULL and skip identity-based
    #: enforcement (lifecycle at auth, delegation at issuance still apply
    #: via agent_id). SET NULL so revoking/deleting the account unlinks
    #: rather than deleting the agent row.
    service_account_id: Mapped[str | None] = mapped_column(
        ForeignKey("service_accounts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    slug: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    agent_type: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    model_provider: Mapped[str] = mapped_column(String(64), default="workbuddy", nullable=False)
    #: Governance lifecycle: REGISTERED|VERIFIED|ACTIVE|SUSPENDED|DEPRECATED|REVOKED.
    #: Nullable on purpose: pre-existing rows stay NULL (legacy, effective ACTIVE
    #: per ``effective_lifecycle_status``). New agents created over HTTP start at
    #: REGISTERED, set explicitly by the create handler.
    lifecycle_status: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    #: active | idle | busy | disabled | error
    status: Mapped[str] = mapped_column(String(16), default="idle", nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    #: Last heartbeat POSTed by the linked agent (or an admin on its behalf).
    #: Nullable: NULL means no beat has ever been recorded (legacy rows);
    #: no age is fabricated from it server-side -- consumers compute age.
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    capabilities: Mapped[list["AgentCapability"]] = relationship(
        back_populates="agent", cascade="all, delete-orphan", lazy="selectin"
    )
    versions: Mapped[list["AgentVersion"]] = relationship(
        back_populates="agent", cascade="all, delete-orphan", lazy="selectin"
    )


class AgentCapability(Base, IdMixin):
    __tablename__ = "agent_capabilities"
    __table_args__ = (UniqueConstraint("agent_id", "capability", name="agent_capability"),)

    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), nullable=False)
    capability: Mapped[str] = mapped_column(String(64), nullable=False)

    agent: Mapped[Agent] = relationship(back_populates="capabilities")


class AgentVersion(Base, IdMixin, TimestampMixin):
    __tablename__ = "agent_versions"
    __table_args__ = (UniqueConstraint("agent_id", "version", name="agent_version"),)

    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    config_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)

    agent: Mapped[Agent] = relationship(back_populates="versions")


class Delegation(Base, IdMixin, TimestampMixin):
    """A recorded, revocable parent->child attenuation (AGENTS.md section 4).

    The child receives only ``capabilities_json`` (a subset of the parent's),
    only on ``resources_json``, and only until ``expires_at`` -- which never
    outlives the delegation that created the parent. Enforcement at mandate
    issuance is a follow-up; this row is the auditable grant of record.
    """

    __tablename__ = "delegations"

    tenant_id: Mapped[str] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    parent_agent_id: Mapped[str] = mapped_column(
        ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    child_agent_id: Mapped[str] = mapped_column(
        ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    capabilities_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    resources_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    #: Chain length of this grant: 1 for a root parent, +1 per nesting level.
    delegation_depth: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoke_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    #: Real principal that created the grant (same actor audit rows use).
    created_by: Mapped[str] = mapped_column(String(120), nullable=False)


class AgentAssignment(Base, IdMixin, TimestampMixin):
    __tablename__ = "agent_assignments"
    #: Satu agen tidak bisa ditugaskan dua kali dengan peran yang sama pada task
    #: yang sama. Ditegakkan database, bukan hanya oleh pemeriksaan di kode:
    #: dua permintaan assign yang berjalan bersamaan sama-sama lolos pemeriksaan.
    __table_args__ = (
        UniqueConstraint("task_id", "agent_id", "role", name="agent_assignment_unique"),
    )

    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), nullable=False)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    tenant_id: Mapped[str | None] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True, index=True
    )
    role: Mapped[str] = mapped_column(String(64), default="executor", nullable=False)
