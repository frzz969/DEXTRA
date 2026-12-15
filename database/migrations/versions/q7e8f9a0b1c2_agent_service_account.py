"""agent service_account_id: bind agent registry row to service account.

Revision ID: q7e8f9a0b1c2
Revises: o6d7e8f9a0b1
Create Date: 2026-12-15

Additive only: nullable ``agents.service_account_id`` FK to
``service_accounts.id`` (SET NULL) plus index. Legacy agents stay NULL
(unlinked) and skip identity-based enforcement.
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "q7e8f9a0b1c2"
down_revision: Union[str, None] = "o6d7e8f9a0b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "agents",
        sa.Column("service_account_id", sa.String(length=64), nullable=True),
    )
    op.create_foreign_key(
        "fk_agents_service_account_id_service_accounts",
        "agents", "service_accounts",
        ["service_account_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_agents_service_account_id", "agents", ["service_account_id"])


def downgrade() -> None:
    op.drop_index("ix_agents_service_account_id", table_name="agents")
    op.drop_constraint("fk_agents_service_account_id_service_accounts", "agents", type_="foreignkey")
    op.drop_column("agents", "service_account_id")
