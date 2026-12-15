"""Workforce: registri agen yang benar-benar ditetapkan.

Hanya empat spesialis yang diakui (§8.4). Menambah baris di sini berarti
menambah agen yang harus benar-benar ada implementasinya — bukan sekadar
mengisi direktori.
"""
from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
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


class Agent(Base, IdMixin, TimestampMixin):
    __tablename__ = "agents"
    __table_args__ = (UniqueConstraint("tenant_id", "slug", name="agent_tenant_slug"),)

    tenant_id: Mapped[str | None] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True, index=True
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
