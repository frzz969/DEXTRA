"""Alert delivery record: durable home for packages/alerts dispatch outcomes.

One row per best-effort delivery record POSTed by the alerts CLI after a
transport attempt (sent / failed / suppressed). The TS stderr line remains
the fallback record when the backend is unreachable; rows here are what
cross-scan dedupe checks read.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, IdMixin, TimestampMixin, utcnow

ALERT_DELIVERY_STATUSES = ("sent", "failed", "suppressed")


class AlertDelivery(Base, IdMixin, TimestampMixin):
    __tablename__ = "alert_deliveries"
    __table_args__ = (
        Index("ix_alert_deliveries_tenant_alert_hash", "tenant_id", "alert_hash"),
    )

    tenant_id: Mapped[str] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    #: Short sha256[:16] of the alert id, as emitted by packages/alerts.
    alert_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    provider: Mapped[str] = mapped_column(String(64), nullable=False)
    #: sent | failed | suppressed (ALERT_DELIVERY_STATUSES).
    status: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    detail_json: Mapped[dict | list | None] = mapped_column(JSON, nullable=True)
    delivered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
