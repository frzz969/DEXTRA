"""Python exporter: DB audit rows -> TS-canonical P4 JSONL (format 1.0.0).

Format source of truth (read, not invented): ``packages/audit-export/src/``
(canonical.ts, manifest.ts, export.ts, verify.ts) and the event contract in
``packages/contracts/src/audit.ts``. This module never recomputes the DB
``entry_hash`` into the export: the exported ``hash``/``prev_hash`` are the
TS canonical hash (see ``canonical_payload``) computed over the mapped event
and re-chained within this export. The DB chain is checked separately by
``db_entry_hash_matches`` and reported outside the manifest, because the
manifest schema is strict and has no field for it.

Known incompatibility, stated honestly: DB ``event_type``/``actor`` values
are mostly outside the TS enums (e.g. ``login_succeeded``, ``user``,
``ops``). They are preserved verbatim rather than mapped to a guessed TS
value; the TS verifier will fail ``event.structure`` for such rows. No
mapping was invented, because a guessed type would fabricate audit facts.
"""
from __future__ import annotations

import hashlib
import json
import re
import secrets
from datetime import datetime, timezone
from typing import Any

from ..models.audit import AuditEvent
from .audit import _payload as _db_payload

EXPORT_FORMAT_VERSION = "1.0.0"

#: Same tokens as `SENSITIVE_DETAIL_TOKENS` in packages/store/src/repository.ts
#: (`assertNoSensitiveDetail`): a detail key whose lowercase form contains one
#: of these must never be exported.
SENSITIVE_DETAIL_TOKENS = ("nik", "phone", "email", "address", "body")

_PLAN_ID_RE = re.compile(r"^plan_[a-z0-9_]+$")
_MANDATE_ID_RE = re.compile(r"^mandate_[a-z0-9_]+$")
_ACTION_ID_RE = re.compile(r"^action_[a-z0-9_]+$")
_EXPORT_ID_RE = re.compile(r"^exp_[a-f0-9]{12}$")


def new_export_id() -> str:
    """`exp_` + 12 lowercase hex chars, matching manifest.ts `export_id`."""
    return f"exp_{secrets.token_hex(6)}"


def _iso_at(moment: datetime) -> str:
    """TS `at` must be datetime with offset (contracts IsoDateTimeSchema).

    Naive DB values (SQLite returns them tz-naive) are UTC by the DB write
    convention in repositories/audit.py, so they get an explicit +00:00.
    """
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    else:
        moment = moment.astimezone(timezone.utc)
    return moment.isoformat(timespec="microseconds")


def _stringify_value(value: Any) -> str:
    """Detail values must be strings in TS (`z.record(z.string(), z.string())`)."""
    if isinstance(value, str):
        return value
    if isinstance(value, bool):  # before int: bool is an int subclass
        return "true" if value else "false"
    if value is None:
        return "null"
    if isinstance(value, (int, float)):
        return json.dumps(value, separators=(",", ":"))
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _redacted_detail(raw: dict) -> tuple[dict[str, str], list[str]]:
    """Drop sensitive-keyed entries, stringify the rest. Returns (detail, dropped keys)."""
    detail: dict[str, str] = {}
    dropped: list[str] = []
    for key, value in raw.items():
        lowered = str(key).lower()
        if any(token in lowered for token in SENSITIVE_DETAIL_TOKENS):
            dropped.append(str(key))
            continue
        detail[str(key)] = _stringify_value(value)
    return detail, dropped


def row_to_canonical_event(row: Any, prev_hash: str | None) -> dict:
    """Map one DB row to a TS AuditEvent-shaped dict (hash not yet set by caller
    if `prev_hash` handling needs it; this function sets prev_hash + hash).

    Mapping groups (DB -> TS):
    - Identity/time: `id` -> `event_id` (DB ids are `evt_<seq:08d>`, matching
      the TS EventId pattern), `at` -> `at` ISO-UTC with offset.
    - Type/actor: `event_type` -> `type`, `actor` -> `actor`, verbatim. Most DB
      values are outside the TS enums; preserved, never guessed (see module doc).
    - Optional ids: `plan_id`/`mandate_id` kept only when they match the TS id
      patterns, otherwise omitted (the TS schema rejects non-matching values).
    - `action_id`: only from DB `action` when it already matches `action_...`;
      DB `action` is a free-form verb, so usually omitted, never reinterpreted.
    - `plan_hash`/`reason_code`: no DB source column; always omitted (optional
      in TS). DB-only columns (`scope`, `action`, `resource`, `decision`,
      `execution_id`, `correlation_id`, `tenant_id`, `seq`) are folded into
      `detail` as strings so no DB fact is lost; on key collision the DB column
      wins, because columns are the source of truth over detail JSON.
    - Detail: sensitive-keyed entries dropped (SENSITIVE_DETAIL_TOKENS), values
      stringified (TS detail is string->string only).
    """
    try:
        raw_detail = json.loads(row.detail_json or "{}")
    except (TypeError, ValueError):
        raw_detail = {}
    if not isinstance(raw_detail, dict):
        raw_detail = {}
    detail, _dropped = _redacted_detail(raw_detail)
    detail.update(
        {
            "scope": str(row.scope),
            "action": str(row.action),
            "resource": str(row.resource),
            "decision": str(row.decision),
            "execution_id": str(row.execution_id),
            "correlation_id": str(row.correlation_id),
            "tenant_id": str(row.tenant_id or ""),
            "seq": str(row.seq),
        }
    )

    event: dict[str, Any] = {
        "event_id": str(row.id),
        "at": _iso_at(row.at),
        "type": str(row.event_type),
        "actor": str(row.actor),
    }
    if _PLAN_ID_RE.match(str(row.plan_id or "")):
        event["plan_id"] = str(row.plan_id)
    if _MANDATE_ID_RE.match(str(row.mandate_id or "")):
        event["mandate_id"] = str(row.mandate_id)
    if _ACTION_ID_RE.match(str(row.action or "")):
        event["action_id"] = str(row.action)
    event["detail"] = {key: detail[key] for key in sorted(detail)}
    event["prev_hash"] = prev_hash
    event["hash"] = ts_audit_hash(event, prev_hash)
    return event


def canonical_payload(event: dict, prev_hash: str | None) -> str:
    """Byte-equivalent of TS `canonicalAuditPayload` (canonical.ts:25-38):
    explicit ordered array, detail as sorted [key, value] pairs, compact JSON.
    """
    pairs = [[key, event["detail"][key]] for key in sorted(event["detail"])]
    payload = [
        prev_hash,
        event["event_id"],
        event["at"],
        event["type"],
        event["actor"],
        event.get("plan_id") or None,
        event.get("mandate_id") or None,
        event.get("action_id") or None,
        event.get("plan_hash") or None,
        event.get("reason_code") or None,
        pairs,
    ]
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False)


def ts_audit_hash(event: dict, prev_hash: str | None) -> str:
    """TS `auditHash`: sha256 hex over the canonical payload string."""
    return hashlib.sha256(canonical_payload(event, prev_hash).encode("utf-8")).hexdigest()


def db_entry_hash_matches(row: Any) -> bool:
    """Recompute the DB (v1/v2, chain_version-aware) entry hash for one row and
    compare with the stored `entry_hash`, using the row's stored `prev_hash`.

    Tenant-scoped exports cannot check linkage (the DB predecessor may belong
    to another tenant), so this checks content consistency only, where
    applicable. It never rewrites the stored hash.
    """
    expected = AuditEvent.compute_hash(str(row.prev_hash), _db_payload(row))
    return expected == row.entry_hash


def _scan_ts_integrity(events: list[dict]) -> dict:
    """Mirror verify.ts scanArtifact/verifyExport integrity recomputation
    (linkage and hash as separate failures, first break stops counting)."""
    verified = 0
    unchained = 0
    broken_at: str | None = None
    broken_index: int | None = None
    expected_prev: str | None = None
    stopped = False
    for index, event in enumerate(events):
        if stopped:
            continue
        if not event.get("hash"):
            unchained += 1
            expected_prev = None
            continue
        if event.get("prev_hash") != expected_prev:
            broken_at, broken_index, stopped = event["event_id"], index, True
        elif ts_audit_hash(event, expected_prev) != event["hash"]:
            broken_at, broken_index, stopped = event["event_id"], index, True
        else:
            verified += 1
            expected_prev = event["hash"]
    # No DB checkpoint concept exists: verify.ts compareCheckpoint(null) is
    # 'missing', which the verifier treats as consistent (not truncated).
    return {
        "verified": verified,
        "unchained": unchained,
        "broken_at": broken_at,
        "broken_index": broken_index,
        "malformed_at": None,
        "checkpoint_status": "missing",
        "ok": broken_at is None,
    }


def build_export(
    rows: Any,
    *,
    exported_by: str,
    export_id: str | None = None,
    exported_at: datetime | None = None,
    source_file: str = "audit_events",
) -> dict:
    """Build (events, jsonl lines, manifest) for rows already in seq ASC order.

    The manifest carries exactly the strict manifest.ts fields. `checkpoint`
    is null because the DB has no checkpoint artifact; `source.file` is the
    DB table name because there is no source file (basename only, no paths).
    Returns also `db_consistent`/`db_checked` (outside the manifest schema):
    per-row DB entry-hash consistency, not part of the TS integrity verdict.
    """
    export_id = export_id or new_export_id()
    if not _EXPORT_ID_RE.match(export_id):
        raise ValueError(f"export_id must match ^exp_[a-f0-9]{{12}}$: {export_id!r}")
    rows = list(rows)

    events: list[dict] = []
    prev_hash: str | None = None
    for row in rows:
        event = row_to_canonical_event(row, prev_hash)
        events.append(event)
        prev_hash = event["hash"]

    lines = [
        json.dumps(e, separators=(",", ":"), ensure_ascii=False) + "\n" for e in events
    ]
    blob = "".join(lines).encode("utf-8")

    def _ref(event: dict | None) -> dict | None:
        if event is None:
            return None
        return {"event_id": event["event_id"], "at": event["at"], "hash": event["hash"]}

    manifest = {
        "format_version": EXPORT_FORMAT_VERSION,
        "export_id": export_id,
        "exported_at": _iso_at(exported_at or datetime.now(timezone.utc)),
        "exported_by": exported_by,
        "source": {"file": source_file},
        "event_count": len(events),
        "range": {
            "first": _ref(events[0] if events else None),
            "last": _ref(events[-1] if events else None),
        },
        "integrity": _scan_ts_integrity(events),
        "checkpoint": None,
        "artifact": {
            "file": f"{export_id}.jsonl",
            "sha256": hashlib.sha256(blob).hexdigest(),
            "bytes": len(blob),
            "lines": len(lines),
        },
    }
    db_checked = len(rows)
    db_consistent = sum(1 for row in rows if db_entry_hash_matches(row))
    return {
        "events": events,
        "lines": lines,
        "manifest": manifest,
        "db_checked": db_checked,
        "db_consistent": db_consistent,
    }
