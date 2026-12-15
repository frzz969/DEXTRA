"""Agent registry lifecycle: pure transition-map logic, no DB.

Mirrors tests/unit/test_policy_engine.py: dependency-light, inserts backend
on sys.path and exercises the pure helpers in dextra.models.workforce.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from dextra.models.workforce import (  # noqa: E402
    AGENT_LIFECYCLE_STATUSES,
    AGENT_LIFECYCLE_TRANSITIONS,
    RESERVED_AGENT_CAPABILITIES,
    effective_lifecycle_status,
    find_reserved_agent_capabilities,
    is_legal_lifecycle_transition,
    legal_lifecycle_targets,
)


def test_transition_map_matches_spec_exactly():
    assert AGENT_LIFECYCLE_TRANSITIONS == {
        "REGISTERED": ("VERIFIED", "REVOKED"),
        "VERIFIED": ("ACTIVE", "REVOKED"),
        "ACTIVE": ("SUSPENDED", "DEPRECATED", "REVOKED"),
        "SUSPENDED": ("ACTIVE", "DEPRECATED", "REVOKED"),
        "DEPRECATED": ("REVOKED",),
        "REVOKED": (),
    }
    assert AGENT_LIFECYCLE_STATUSES == (
        "REGISTERED", "VERIFIED", "ACTIVE", "SUSPENDED", "DEPRECATED", "REVOKED",
    )
    assert set(AGENT_LIFECYCLE_TRANSITIONS) == set(AGENT_LIFECYCLE_STATUSES)
    for targets in AGENT_LIFECYCLE_TRANSITIONS.values():
        assert set(targets) <= set(AGENT_LIFECYCLE_STATUSES)


def test_every_pair_agrees_with_map():
    for current in AGENT_LIFECYCLE_STATUSES:
        for target in AGENT_LIFECYCLE_STATUSES:
            expected = target in AGENT_LIFECYCLE_TRANSITIONS[current]
            assert is_legal_lifecycle_transition(current, target) is expected


def test_revoked_is_terminal():
    assert legal_lifecycle_targets("REVOKED") == ()
    assert not any(
        is_legal_lifecycle_transition("REVOKED", t) for t in AGENT_LIFECYCLE_STATUSES
    )


def test_no_shortcuts():
    # REGISTERED cannot skip verification straight to ACTIVE, etc.
    assert not is_legal_lifecycle_transition("REGISTERED", "ACTIVE")
    assert not is_legal_lifecycle_transition("REGISTERED", "SUSPENDED")
    assert not is_legal_lifecycle_transition("VERIFIED", "SUSPENDED")
    assert not is_legal_lifecycle_transition("DEPRECATED", "ACTIVE")
    assert not is_legal_lifecycle_transition("ACTIVE", "ACTIVE")  # no self-loop


def test_legacy_null_is_effective_active_but_stored_unchanged():
    assert effective_lifecycle_status(None) == "ACTIVE"
    assert effective_lifecycle_status("") == "ACTIVE"
    assert effective_lifecycle_status("VERIFIED") == "VERIFIED"
    assert legal_lifecycle_targets(None) == AGENT_LIFECYCLE_TRANSITIONS["ACTIVE"]
    assert is_legal_lifecycle_transition(None, "SUSPENDED")
    assert not is_legal_lifecycle_transition(None, "VERIFIED")


def test_unknown_statuses_have_no_legal_targets():
    assert legal_lifecycle_targets("BOGUS") == ()
    assert not is_legal_lifecycle_transition("ACTIVE", "BOGUS")
    assert not is_legal_lifecycle_transition("BOGUS", "ACTIVE")


def test_reserved_agent_capabilities_match_service_account_set():
    # Same governance set as RESERVED_SERVICE_CAPABILITIES in
    # repositories/credentials.py (approve/issue_mandate/revoke_mandate).
    assert RESERVED_AGENT_CAPABILITIES == ("approve", "issue_mandate", "revoke_mandate")
    assert find_reserved_agent_capabilities(["read_workforce", "approve"]) == ("approve",)
    assert find_reserved_agent_capabilities(["route_task", "create_plan"]) == ()
    assert find_reserved_agent_capabilities([]) == ()
    assert find_reserved_agent_capabilities(None) == ()
    assert find_reserved_agent_capabilities(["revoke_mandate", "issue_mandate", "execute"]) == (
        "issue_mandate", "revoke_mandate",
    )
