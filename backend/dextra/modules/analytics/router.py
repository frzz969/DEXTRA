"""Agregasi harian eksekusi untuk chart (7 hari terakhir, UTC).

Dihitung dari started_at nyata yang tersimpan, tenant pemanggil saja.
Baris tanpa started_at tidak dihitung ke hari mana pun.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, require_capability
from ...database.session import get_db
from ...models.execution import Execution

router = APIRouter(tags=["analytics"])

_STATUSES = ("succeeded", "failed", "blocked", "pending", "running", "skipped")


@router.get("/analytics/daily")
def analytics_daily(days: int = 7, db: Session = Depends(get_db), caller: CallerContext = Depends(require_capability("view_own"))) -> dict:
    tenant_id = require_tenant(caller)
    day_count = min(max(days, 1), 90)
    now = datetime.now(timezone.utc)
    today = now.date()
    days = [today - timedelta(days=i) for i in range(day_count - 1, -1, -1)]
    buckets = {d.isoformat(): {"date": d.isoformat(), "total": 0, **{s: 0 for s in _STATUSES}} for d in days}
    start = datetime(days[0].year, days[0].month, days[0].day, tzinfo=timezone.utc)
    rows = db.scalars(
        scope_to_tenant(
            select(Execution).where(Execution.started_at >= start, Execution.started_at.is_not(None)),
            Execution,
            caller,
        )
    ).all()
    for row in rows:
        moment = row.started_at
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        key = moment.date().isoformat()
        bucket = buckets.get(key)
        if bucket is None:
            continue
        bucket["total"] += 1
        if row.status in _STATUSES:
            bucket[row.status] += 1
    return {"tenant_id": tenant_id, "days": day_count, "items": [buckets[d.isoformat()] for d in days]}


# "cancelled" is a newer terminal execution status (set by the execution
# cancel endpoint). It is counted here even though older rows never carry it:
# the column is a free string, so no schema change is needed to aggregate it.
_AGENT_TERMINAL_STATUSES = ("succeeded", "failed", "blocked", "cancelled")


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo is not None else moment.replace(tzinfo=timezone.utc)


@router.get("/analytics/agents")
def analytics_agents(days: int = 7, db: Session = Depends(get_db), caller: CallerContext = Depends(require_capability("view_own"))) -> dict:
    """Per-agent execution aggregates for the caller's tenant only.

    Auth mirrors /analytics/daily exactly: explicit ``view_own`` capability
    (AGENTS §7; every role and both token scopes carry it, and
    require_capability also rejects pending-MFA sessions), tenant
    fail-closed via require_tenant + scope_to_tenant.
    Window mirrors daily: ?days= default 7, clamped 1..90, anchored to the
    start of day (UTC) `days - 1` days ago. Rows are windowed on
    started_at when present, else created_at (pending rows may have no
    started_at; daily excludes those, this endpoint counts them by created_at).
    success_rate is succeeded / terminal (succeeded+failed+blocked+cancelled)
    and null when there are no terminal rows — never fabricated as 0 or 1.
    avg_duration_ms uses only rows that carry duration_ms; null if none do.
    tokens_in_total/tokens_out_total/cost_usd_total sum only rows carrying a
    measured value; null when no row in the group measured one.
    """
    tenant_id = require_tenant(caller)
    day_count = min(max(days, 1), 90)
    now = datetime.now(timezone.utc)
    today = now.date()
    start_date = today - timedelta(days=day_count - 1)
    start = datetime(start_date.year, start_date.month, start_date.day, tzinfo=timezone.utc)
    rows = db.scalars(scope_to_tenant(select(Execution), Execution, caller)).all()
    groups: dict[str, dict] = {}
    for row in rows:
        ref = row.started_at or row.created_at
        if ref is None or _aware(ref) < start:
            continue
        agent_id = row.agent_id or "unknown"
        group = groups.get(agent_id)
        if group is None:
            group = {
                "agent_id": agent_id,
                "total": 0,
                "succeeded": 0,
                "failed": 0,
                "blocked": 0,
                "cancelled": 0,
                "running": 0,
                "_terminal": 0,
                "_duration_sum": 0,
                "_duration_count": 0,
                "_tokens_in_sum": 0,
                "_tokens_in_count": 0,
                "_tokens_out_sum": 0,
                "_tokens_out_count": 0,
                "_cost_sum": 0.0,
                "_cost_count": 0,
                "_last": None,
            }
            groups[agent_id] = group
        group["total"] += 1
        if row.status in ("succeeded", "failed", "blocked", "cancelled", "running"):
            group[row.status] += 1
        if row.status in _AGENT_TERMINAL_STATUSES:
            group["_terminal"] += 1
        if row.duration_ms is not None:
            group["_duration_sum"] += row.duration_ms
            group["_duration_count"] += 1
        #: Usage sums cover only rows that actually measured a value;
        #: NULL rows are absence of data, never 0.
        if getattr(row, "tokens_in", None) is not None:
            group["_tokens_in_sum"] += row.tokens_in
            group["_tokens_in_count"] += 1
        if getattr(row, "tokens_out", None) is not None:
            group["_tokens_out_sum"] += row.tokens_out
            group["_tokens_out_count"] += 1
        if getattr(row, "cost_usd", None) is not None:
            group["_cost_sum"] += row.cost_usd
            group["_cost_count"] += 1
        if group["_last"] is None or _aware(ref) > _aware(group["_last"]):
            group["_last"] = ref
    items = []
    for group in groups.values():
        terminal = group.pop("_terminal")
        duration_count = group.pop("_duration_count")
        duration_sum = group.pop("_duration_sum")
        tokens_in_sum = group.pop("_tokens_in_sum")
        tokens_in_count = group.pop("_tokens_in_count")
        tokens_out_sum = group.pop("_tokens_out_sum")
        tokens_out_count = group.pop("_tokens_out_count")
        cost_sum = group.pop("_cost_sum")
        cost_count = group.pop("_cost_count")
        last = group.pop("_last")
        group["success_rate"] = round(group["succeeded"] / terminal, 4) if terminal else None
        group["avg_duration_ms"] = round(duration_sum / duration_count, 2) if duration_count else None
        group["tokens_in_total"] = tokens_in_sum if tokens_in_count else None
        group["tokens_out_total"] = tokens_out_sum if tokens_out_count else None
        group["cost_usd_total"] = round(cost_sum, 6) if cost_count else None
        group["last_execution_at"] = _aware(last).isoformat() if last is not None else None
        items.append(group)
    items.sort(key=lambda item: (-item["total"], item["agent_id"]))
    return {"tenant_id": tenant_id, "days": day_count, "items": items}
