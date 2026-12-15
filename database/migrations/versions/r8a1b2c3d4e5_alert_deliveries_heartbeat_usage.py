"""alert_deliveries table + agents.last_heartbeat_at + execution usage columns.

Revision ID: r8a1b2c3d4e5
Revises: q7e8f9a0b1c2
Create Date: 2026-12-15

Additive only, reversible: new ``alert_deliveries`` table (durable record
of packages/alerts dispatch outcomes, keyed by tenant + alert_hash for
dedupe), nullable ``agents.last_heartbeat_at``, and nullable
``executions.tokens_in`` / ``tokens_out`` / ``cost_usd`` (NULL means the
adapter measured nothing; never backfilled with zeros).
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "r8a1b2c3d4e5"
down_revision: Union[str, None] = "q7e8f9a0b1c2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "alert_deliveries",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("alert_hash", sa.String(length=64), nullable=False),
        sa.Column("kind", sa.String(length=64), nullable=False),
        sa.Column("provider", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("detail_json", sa.JSON(), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], ondelete="CASCADE",
            name="fk_alert_deliveries_tenant_id_tenants",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_alert_deliveries"),
    )
    op.create_index("ix_alert_deliveries_tenant_id", "alert_deliveries", ["tenant_id"])
    op.create_index("ix_alert_deliveries_alert_hash", "alert_deliveries", ["alert_hash"])
    op.create_index("ix_alert_deliveries_status", "alert_deliveries", ["status"])
    op.create_index(
        "ix_alert_deliveries_tenant_alert_hash", "alert_deliveries",
        ["tenant_id", "alert_hash"],
    )

    op.add_column(
        "agents",
        sa.Column("last_heartbeat_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "executions",
        sa.Column("tokens_in", sa.Integer(), nullable=True),
    )
    op.add_column(
        "executions",
        sa.Column("tokens_out", sa.Integer(), nullable=True),
    )
    op.add_column(
        "executions",
        sa.Column("cost_usd", sa.Float(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("executions", "cost_usd")
    op.drop_column("executions", "tokens_out")
    op.drop_column("executions", "tokens_in")
    op.drop_column("agents", "last_heartbeat_at")
    op.drop_index("ix_alert_deliveries_tenant_alert_hash", table_name="alert_deliveries")
    op.drop_index("ix_alert_deliveries_status", table_name="alert_deliveries")
    op.drop_index("ix_alert_deliveries_alert_hash", table_name="alert_deliveries")
    op.drop_index("ix_alert_deliveries_tenant_id", table_name="alert_deliveries")
    op.drop_table("alert_deliveries")
