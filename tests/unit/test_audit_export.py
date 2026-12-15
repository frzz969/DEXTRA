"""Audit-export mapper: DB rows -> TS-canonical P4 events (format 1.0.0).

Replacement for the retired TS parity test that compared `packages/audit-export`
against the legacy TS store chain (now retired). The P4 format now has exactly two
implementations to keep honest: the TS canonical module (verifier) and this
Python exporter. These tests pin the Python side: canonical payload shape,
sensitive-key redaction, DB entry-hash consistency, and manifest fields.

Rows are `types.SimpleNamespace`, following `tests/unit/test_policy_engine.py`:
sys.path insert for `backend/`, plain import, no DB session. The DB-hash
fixture is built with the production `_payload`/`compute_hash` helpers so the
stored `entry_hash` is the same value a real append would have written.
"""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from dextra.models.audit import AuditEvent  # noqa: E402
from dextra.repositories import audit_export as ae  # noqa: E402
from dextra.repositories.audit import _payload as _db_payload  # noqa: E402

AT = datetime(2026, 12, 15, 4, 30, 0, tzinfo=timezone.utc)


def make_row(**overrides):
    row = SimpleNamespace(
        id="evt_00000001",
        seq=1,
        at=AT,
        event_type="action_executed",
        actor="executor",
        scope="tenant:t1",
        action="read",
        resource="audit_events",
        decision="allow",
        plan_id="plan_bench_1",
        mandate_id="mandate_bench_1",
        execution_id="exec_1",
        correlation_id="corr_1",
        tenant_id="t1",
        detail_json=json.dumps({"note": "synthetic", "count": 42}),
        chain_version=2,
        prev_hash="",
        entry_hash="",
    )
    for key, value in overrides.items():
        setattr(row, key, value)
    if not row.entry_hash:
        row.entry_hash = AuditEvent.compute_hash(str(row.prev_hash), _db_payload(row))
    return row


def test_canonical_payload_shape_matches_ts_field_order():
    event = {
        "event_id": "evt_00000001",
        "at": "2026-12-15T04:30:00.000000+00:00",
        "type": "action_executed",
        "actor": "executor",
        "plan_id": "plan_bench_1",
        "mandate_id": "mandate_bench_1",
        "action_id": "action_a",
        "plan_hash": "sha256:" + "a" * 64,
        "reason_code": "AUDIT_WRITE_FAILED",
        "detail": {"zeta": "1", "alpha": "2"},
    }
    payload = ae.canonical_payload(event, None)
    expected = json.dumps(
        [
            None,
            "evt_00000001",
            "2026-12-15T04:30:00.000000+00:00",
            "action_executed",
            "executor",
            "plan_bench_1",
            "mandate_bench_1",
            "action_a",
            "sha256:" + "a" * 64,
            "AUDIT_WRITE_FAILED",
            [["alpha", "2"], ["zeta", "1"]],
        ],
        separators=(",", ":"),
        ensure_ascii=False,
    )
    assert payload == expected
    assert ae.ts_audit_hash(event, None) == hashlib.sha256(expected.encode("utf-8")).hexdigest()


def test_row_to_canonical_event_shape_and_chaining():
    row = make_row()
    event = ae.row_to_canonical_event(row, None)
    assert event["event_id"] == "evt_00000001"
    assert event["at"] == "2026-12-15T04:30:00.000000+00:00"
    assert event["type"] == "action_executed"
    assert event["actor"] == "executor"
    assert event["plan_id"] == "plan_bench_1"
    assert event["mandate_id"] == "mandate_bench_1"
    # DB `action` is a free-form verb ("read"), not an action_ id: omitted.
    assert "action_id" not in event
    assert event["prev_hash"] is None
    # DB-only columns fold into detail; detail values are stringified, keys sorted.
    assert event["detail"]["scope"] == "tenant:t1"
    assert event["detail"]["action"] == "read"
    assert event["detail"]["tenant_id"] == "t1"
    assert event["detail"]["seq"] == "1"
    assert event["detail"]["count"] == "42"
    assert list(event["detail"]) == sorted(event["detail"])
    # Re-chaining: exported hash is the TS canonical hash over this event.
    assert event["hash"] == ae.ts_audit_hash(event, None)


def test_sensitive_detail_keys_are_redacted():
    row = make_row(
        entry_hash="",
        detail_json=json.dumps(
            {
                "email": "a@example.com",
                "phone_number": "0812000",
                "NIK": "3201000000000001",
                "home_address": "Jl. Contoh",
                "body": "secret text",
                "note": "keep me",
            }
        ),
    )
    event = ae.row_to_canonical_event(row, None)
    for dropped in ("email", "phone_number", "NIK", "home_address", "body"):
        assert dropped not in event["detail"]
    assert event["detail"]["note"] == "keep me"
    # Redacted values must not leak anywhere in the exported event.
    blob = json.dumps(event)
    for secret in ("a@example.com", "0812000", "3201000000000001", "Jl. Contoh", "secret text"):
        assert secret not in blob


def test_non_matching_plan_and_mandate_ids_are_omitted():
    row = make_row(plan_id="not-a-ts-id", mandate_id="", entry_hash="")
    event = ae.row_to_canonical_event(row, None)
    assert "plan_id" not in event
    assert "mandate_id" not in event


def test_db_entry_hash_consistency_flag_detects_tampered_row():
    good = make_row()
    assert ae.db_entry_hash_matches(good) is True

    # Tamper with the stored detail without updating entry_hash: the DB
    # consistency flag must flip, even though the TS re-hash still chains.
    tampered = make_row()
    tampered.detail_json = json.dumps({"note": "tampered", "count": 42})
    assert ae.db_entry_hash_matches(tampered) is False


def test_manifest_fields_format_and_missing_checkpoint():
    row = make_row()
    result = ae.build_export(
        [row],
        exported_by="test",
        export_id="exp_0123456789ab",
        exported_at=AT,
    )
    manifest = result["manifest"]
    assert manifest["format_version"] == "1.0.0"
    assert manifest["export_id"] == "exp_0123456789ab"
    assert manifest["exported_by"] == "test"
    assert manifest["event_count"] == 1
    # No DB checkpoint artifact exists: checkpoint is null and the TS-style
    # integrity scan reports checkpoint_status "missing" (not truncated).
    assert manifest["checkpoint"] is None
    assert manifest["integrity"]["checkpoint_status"] == "missing"
    assert manifest["integrity"]["verified"] == 1
    assert manifest["integrity"]["ok"] is True
    assert manifest["range"]["first"]["event_id"] == "evt_00000001"
    assert manifest["range"]["last"]["event_id"] == "evt_00000001"
    assert manifest["artifact"]["file"] == "exp_0123456789ab.jsonl"
    assert manifest["artifact"]["lines"] == 1
    assert manifest["artifact"]["bytes"] == len("".join(result["lines"]).encode("utf-8"))
    # DB consistency is reported outside the strict manifest schema.
    assert result["db_checked"] == 1
    assert result["db_consistent"] == 1


def test_build_export_counts_tampered_row_as_db_inconsistent():
    tampered = make_row()
    tampered.detail_json = json.dumps({"note": "tampered"})
    result = ae.build_export([tampered], exported_by="test")
    assert result["db_checked"] == 1
    assert result["db_consistent"] == 0
    # The tamper does not break the TS chain: the exporter re-chains, so the
    # manifest integrity verdict stays ok. DB tampering is the separate flag.
    assert result["manifest"]["integrity"]["ok"] is True
