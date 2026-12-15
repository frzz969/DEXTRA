"""agent lifecycle: nullable governance lifecycle_status on agents.

Revision ID: n5c6d7e8f9a0
Revises: m4b5c6d7e8f9
Create Date: 2026-12-15

Additive only: existing rows stay NULL (legacy, effective ACTIVE in code).
New agents created over HTTP are set to REGISTERED by the create handler.
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "n5c6d7e8f9a0"
down_revision: Union[str, None] = "m4b5c6d7e8f9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("agents", sa.Column("lifecycle_status", sa.String(length=16), nullable=True))
    op.create_index("ix_agents_lifecycle_status", "agents", ["lifecycle_status"])


def downgrade() -> None:
    op.drop_index("ix_agents_lifecycle_status", table_name="agents")
    op.drop_column("agents", "lifecycle_status")
