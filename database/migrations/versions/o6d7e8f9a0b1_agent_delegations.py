"""agent delegations: recorded parent->child capability grants.

Revision ID: o6d7e8f9a0b1
Revises: n5c6d7e8f9a0
Create Date: 2026-12-15

Additive only: new ``delegations`` table. Child capabilities are a subset of
the parent's, expiry never outlives the parent's own delegation, and every
grant is revocable (``revoked_at``).
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "o6d7e8f9a0b1"
down_revision: Union[str, None] = "n5c6d7e8f9a0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "delegations",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("parent_agent_id", sa.String(length=64), nullable=False),
        sa.Column("child_agent_id", sa.String(length=64), nullable=False),
        sa.Column("capabilities_json", sa.JSON(), nullable=False),
        sa.Column("resources_json", sa.JSON(), nullable=False),
        sa.Column("delegation_depth", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_reason", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(length=120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE", name="fk_delegations_tenant_id_tenants"),
        sa.ForeignKeyConstraint(["parent_agent_id"], ["agents.id"], ondelete="CASCADE", name="fk_delegations_parent_agent_id_agents"),
        sa.ForeignKeyConstraint(["child_agent_id"], ["agents.id"], ondelete="CASCADE", name="fk_delegations_child_agent_id_agents"),
        sa.PrimaryKeyConstraint("id", name="pk_delegations"),
    )
    op.create_index("ix_delegations_tenant_id", "delegations", ["tenant_id"])
    op.create_index("ix_delegations_parent_agent_id", "delegations", ["parent_agent_id"])
    op.create_index("ix_delegations_child_agent_id", "delegations", ["child_agent_id"])


def downgrade() -> None:
    op.drop_index("ix_delegations_child_agent_id", table_name="delegations")
    op.drop_index("ix_delegations_parent_agent_id", table_name="delegations")
    op.drop_index("ix_delegations_tenant_id", table_name="delegations")
    op.drop_table("delegations")
