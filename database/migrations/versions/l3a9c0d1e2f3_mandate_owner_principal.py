"""Pemilik mandate (owner_principal_id).

Revision ID: l3a9c0d1e2f3
Revises: k2f7b8c9d0e1
Create Date: 2026-12-15

Kolom nullable: principal pembuat plan (user atau service account),
ditetapkan oleh ``governance.mandate.issue`` dari baris plan tersimpan.

Baris lama tetap NULL secara sengaja. Untuk mandate NULL, aturan lama
tenant+capability tetap berlaku; tidak ada backfill karena pemilik baris
lama tidak dapat dipastikan dari data yang tersedia. Tanpa foreign key
karena pemilik bisa dibentuk ke users maupun service_accounts.
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "l3a9c0d1e2f3"
down_revision: Union[str, None] = "k2f7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "mandates", sa.Column("owner_principal_id", sa.String(length=64), nullable=True)
    )
    op.create_index(
        "ix_mandates_owner_principal_id", "mandates", ["owner_principal_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_mandates_owner_principal_id", table_name="mandates")
    op.drop_column("mandates", "owner_principal_id")
