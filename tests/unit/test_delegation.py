"""Agent delegation: pure attenuation logic, no DB.

Mirrors tests/unit/test_agent_lifecycle.py: inserts backend on sys.path and
exercises the pure helpers in dextra.models.workforce.
"""
from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from dextra.models.workforce import (  # noqa: E402
    DELEGATION_CAPABILITY_ESCALATION,
    DELEGATION_DEPTH_EXCEEDED,
    DELEGATION_EXPIRY_EXCEEDS_PARENT,
    DELEGATION_EXPIRY_NOT_IN_FUTURE,
    DELEGATION_EXPIRY_REQUIRED,
    DELEGATION_INVALID_DEPTH,
    DELEGATION_RESERVED_CAPABILITY,
    MAX_DELEGATION_DEPTH,
    RESERVED_AGENT_CAPABILITIES,
    delegation_active,
    is_subset,
    validate_delegation,
)

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
FUTURE = NOW + timedelta(hours=1)
LATER = NOW + timedelta(hours=2)
PAST = NOW - timedelta(hours=1)


def test_max_depth_is_documented_constant() -> None:
    assert MAX_DELEGATION_DEPTH == 3


def test_is_subset() -> None:
    assert is_subset([], []) is True
    assert is_subset(["read"], ["read", "write"]) is True
    assert is_subset(["write"], ["read"]) is False
    assert is_subset(None, ["read"]) is True
    assert is_subset(["read"], None) is False


def test_parent_without_capabilities_fails_closed() -> None:
    # Parent has no AgentCapability rows -> empty set -> only empty child caps.
    assert is_subset([], []) is True
    assert is_subset(["read"], []) is False
    codes = validate_delegation([], ["read"], None, FUTURE, 1, now=NOW)
    assert codes == (DELEGATION_CAPABILITY_ESCALATION,)


def test_legal_delegation_has_no_codes() -> None:
    assert validate_delegation(["read", "write"], ["read"], None, FUTURE, 1, now=NOW) == ()
    assert validate_delegation(["read"], [], None, FUTURE, 3, now=NOW) == ()


def test_reserved_never_delegable_even_if_parent_holds_them() -> None:
    for cap in RESERVED_AGENT_CAPABILITIES:
        codes = validate_delegation([cap, "read"], [cap], None, FUTURE, 1, now=NOW)
        assert codes[0] == DELEGATION_RESERVED_CAPABILITY


def test_depth_limits() -> None:
    assert validate_delegation(["read"], ["read"], None, FUTURE, 3, now=NOW) == ()
    assert validate_delegation(["read"], ["read"], None, FUTURE, 4, now=NOW) == (
        DELEGATION_DEPTH_EXCEEDED,
    )
    assert validate_delegation(["read"], ["read"], None, FUTURE, 0, now=NOW) == (
        DELEGATION_INVALID_DEPTH,
    )


def test_child_expiry_must_not_outlive_parent_delegation() -> None:
    assert validate_delegation(["read"], ["read"], FUTURE, FUTURE, 2, now=NOW) == ()
    assert validate_delegation(["read"], ["read"], FUTURE, LATER, 2, now=NOW) == (
        DELEGATION_EXPIRY_EXCEEDS_PARENT,
    )
    # Root parent: no parent expiry bound.
    assert validate_delegation(["read"], ["read"], None, LATER, 1, now=NOW) == ()


def test_expiry_required_and_in_future() -> None:
    assert validate_delegation(["read"], ["read"], None, None, 1, now=NOW) == (
        DELEGATION_EXPIRY_REQUIRED,
    )
    assert validate_delegation(["read"], ["read"], None, PAST, 1, now=NOW) == (
        DELEGATION_EXPIRY_NOT_IN_FUTURE,
    )
    assert validate_delegation(["read"], ["read"], None, NOW, 1, now=NOW) == (
        DELEGATION_EXPIRY_NOT_IN_FUTURE,
    )
    # Without `now`, the pure helper only checks requested values vs each other.
    assert validate_delegation(["read"], ["read"], None, PAST, 1) == ()


def test_multiple_codes_in_stable_order() -> None:
    codes = validate_delegation([], ["approve"], FUTURE, LATER, 4, now=NOW)
    assert codes == (
        DELEGATION_RESERVED_CAPABILITY,
        DELEGATION_CAPABILITY_ESCALATION,
        DELEGATION_DEPTH_EXCEEDED,
        DELEGATION_EXPIRY_EXCEEDS_PARENT,
    )


def test_delegation_active() -> None:
    assert delegation_active({"revoked_at": None, "expires_at": FUTURE}, NOW) is True
    assert delegation_active({"revoked_at": NOW, "expires_at": FUTURE}, NOW) is False
    assert delegation_active({"revoked_at": None, "expires_at": PAST}, NOW) is False
    assert delegation_active({"revoked_at": None, "expires_at": NOW}, NOW) is False


def test_delegation_active_naive_datetimes_treated_as_utc() -> None:
    naive_now = datetime(2026, 12, 15, 12, 0)
    assert delegation_active(
        {"revoked_at": None, "expires_at": datetime(2026, 12, 15, 13, 0)}, naive_now
    ) is True
    assert validate_delegation(
        ["read"], ["read"], None, datetime(2026, 12, 15, 11, 0), 1, now=naive_now
    ) == (DELEGATION_EXPIRY_NOT_IN_FUTURE,)


def test_delegation_active_accepts_object_rows() -> None:
    class Row:
        revoked_at = None
        expires_at = FUTURE

    assert delegation_active(Row(), NOW) is True
