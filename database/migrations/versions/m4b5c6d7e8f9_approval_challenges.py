"""approval_challenges: server-issued one-time approval codes.

Revision ID: m4b5c6d7e8f9
Revises: l3a9c0d1e2f3
Create Date: 2026-12-15

Stores only the SHA-256 hash of the 6-digit code, bound to
(tenant_id, plan_id, plan_hash, approver_id); consumed_at marks single use.
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "m4b5c6d7e8f9"
down_revision: Union[str, None] = "l3a9c0d1e2f3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "approval_challenges",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("plan_id", sa.String(length=64), nullable=False),
        sa.Column("plan_hash", sa.String(length=128), nullable=False),
        sa.Column("approver_id", sa.String(length=64), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE", name="fk_approval_challenges_tenant_id_tenants"),
        sa.PrimaryKeyConstraint("id", name="pk_approval_challenges"),
    )
    op.create_index("ix_approval_challenges_tenant_id", "approval_challenges", ["tenant_id"])
    op.create_index("ix_approval_challenges_plan_id", "approval_challenges", ["plan_id"])
    op.create_index("ix_approval_challenges_approver_id", "approval_challenges", ["approver_id"])


def downgrade() -> None:
    op.drop_index("ix_approval_challenges_approver_id", table_name="approval_challenges")
    op.drop_index("ix_approval_challenges_plan_id", table_name="approval_challenges")
    op.drop_index("ix_approval_challenges_tenant_id", table_name="approval_challenges")
    op.drop_table("approval_challenges")
