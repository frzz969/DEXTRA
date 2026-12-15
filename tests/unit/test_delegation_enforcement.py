"""Delegation enforcement at issuance/execution: pure helper ``delegation_grants``.

Mirrors tests/unit/test_delegation.py: inserts backend on sys.path, no DB.
"""
from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from dextra.governance.mandate import ACTION_CAPABILITIES, delegation_grants  # noqa: E402

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)


def _row(capabilities, expires_at=None, revoked_at=None):
    return {
        "capabilities_json": capabilities,
        "expires_at": expires_at if expires_at is not None else NOW + timedelta(hours=1),
        "revoked_at": revoked_at,
    }


def test_no_delegations_legacy_passes():
    # Direct/legacy agents have no delegation rows: enforcement does not apply.
    assert delegation_grants([], "send_email", NOW) is True
    assert delegation_grants(None, "send_email", NOW) is True


def test_action_capability_mapping():
    assert ACTION_CAPABILITIES == {
        "send_email": "send",
        "send_message": "send",
        "create_calendar_event": "create",
        "create_task": "create_task",
        "task": "create_task",
    }
    assert delegation_grants([_row(["send"])], "send_email", NOW) is True
    assert delegation_grants([_row(["send"])], "send_message", NOW) is True
    assert delegation_grants([_row(["create"])], "create_calendar_event", NOW) is True
    assert delegation_grants([_row(["create_task"])], "create_task", NOW) is True
    assert delegation_grants([_row(["create_task"])], "task", NOW) is True


def test_unmapped_action_type_requires_itself():
    assert delegation_grants([_row(["custom_action"])], "custom_action", NOW) is True
    assert delegation_grants([_row(["send"])], "custom_action", NOW) is False


def test_missing_capability_denied():
    assert delegation_grants([_row(["read"])], "send_email", NOW) is False
    assert delegation_grants([_row([])], "send_email", NOW) is False


def test_expired_grant_denied_and_boundary():
    expired = _row(["send"], expires_at=NOW - timedelta(seconds=1))
    at_now = _row(["send"], expires_at=NOW)
    assert delegation_grants([expired], "send_email", NOW) is False
    assert delegation_grants([at_now], "send_email", NOW) is False


def test_revoked_grant_denied():
    revoked = _row(["send"], revoked_at=NOW - timedelta(minutes=1))
    assert delegation_grants([revoked], "send_email", NOW) is False


def test_any_active_grant_suffices():
    rows = [_row(["send"], revoked_at=NOW), _row(["read"]), _row(["send"])]
    assert delegation_grants(rows, "send_email", NOW) is True


def test_capabilities_as_json_string():
    assert delegation_grants([_row('["send"]')], "send_email", NOW) is True
    assert delegation_grants([_row("not json")], "send_email", NOW) is False


def test_naive_datetimes_treated_as_utc():
    row = {"capabilities_json": ["send"], "expires_at": datetime(2026, 12, 15, 13, 0), "revoked_at": None}
    assert delegation_grants([row], "send_email", NOW) is True
