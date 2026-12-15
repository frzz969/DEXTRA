"""Pure unit tests for office intake rules.

No fastapi/dextra application imports: this suite must pass in an
environment without the web stack, which is the point of extracting
``intake_rules`` from the router. Single-sentence cases mirror the legacy
router behavior; multi-action cases pin the bounded segmentation contract.
"""
from __future__ import annotations

import pathlib

import pytest

from dextra.modules.office_agent import intake_rules as ir


# ---- stdlib-only boundary ----

def test_intake_rules_has_no_fastapi_or_dextra_imports():
    src = pathlib.Path(ir.__file__).read_text(encoding="utf-8")
    assert "fastapi" not in src
    assert "from dextra" not in src and "import dextra" not in src


# ---- legacy single-sentence parity: classify ----

@pytest.mark.parametrize("text,expected", [
    ("kirim email ke tim", "send_email"),
    ("surat untuk klien", "send_email"),
    ("buat task revisi", "create_task"),
    ("tugas baru", "create_task"),
    ("jadwal rapat koordinasi", "create_calendar_event"),
    ("meeting besok", "create_calendar_event"),
    ("halo dunia tanpa kata kunci", "send_email"),  # legacy default
])
def test_classify_preserves_legacy_behavior(text, expected):
    assert ir.classify(text) == expected


def test_classify_priority_email_before_task_before_calendar():
    assert ir.classify("email dan task rapat") == "send_email"
    assert ir.classify("task rapat") == "create_task"


def test_classify_segment_has_no_default():
    assert ir.classify_segment("halo dunia") is None
    assert ir.classify_segment("buat task x") == "create_task"


# ---- legacy parity: extract / questions / timezone ----

def test_extract_email_fields_lowercased_like_legacy():
    fields = ir.extract_fields(
        "kirim email To: Budi@Example.Test\nsubject: Laporan\nbody: Isi surat", {}
    )
    assert fields["recipient"] == "budi@example.test"
    assert fields["subject"] == "laporan"
    assert fields["body"] == "isi surat"


def test_extract_never_overwrites_prefilled_fields():
    fields = ir.extract_fields("task title: Baru", {"title": "lama"})
    assert fields["title"] == "lama"


def test_extract_calendar_fields_and_timezone():
    fields = ir.extract_fields(
        "meeting title: Rapat\nwhen: Jumat 09:00\ntimezone: WIB", {}
    )
    assert fields["title"] == "rapat"
    assert fields["when"] == "jumat 09:00"
    assert fields["timezone"] == "wib"


def test_questions_for_missing_and_complete():
    assert [q["field"] for q in ir.questions_for("send_email", {"recipient": "a@x"})] == ["subject", "body"]
    assert ir.questions_for("create_task", {"title": "x"}) == []
    assert ir.questions_for("create_calendar_event", {"title": "x"})[0]["question"] == \
        "Isi when untuk create_calendar_event."


def test_canonicalize_timezone_labels_and_aliases():
    assert ir.canonicalize_timezone({"tz": "WITA"}) == {"timezone": "Asia/Makassar"}
    assert ir.canonicalize_timezone({"timezone": "asia/jayapura"}) == {"timezone": "Asia/Jayapura"}
    assert ir.canonicalize_timezone({}) == {}
    with pytest.raises(ir.InvalidTimezone):
        ir.canonicalize_timezone({"timezone": "Mars/Olympus"})


def test_params_for_single_action_parity():
    assert ir.params_for("send_email", {"recipient": "a@x", "subject": "s", "body": "b"}) == \
        {"to": "a@x", "subject": "s", "body": "b"}
    assert ir.params_for("create_task", {"title": "t", "body": "d"}) == \
        {"title": "t", "description": "d"}
    assert ir.params_for(
        "create_calendar_event", {"title": "t", "when": "w", "timezone": "Asia/Makassar"}
    ) == {"title": "t", "when": "w", "timezone": "Asia/Makassar"}


# ---- segmentation fallback (backward compatible single-action) ----

def test_single_sentence_never_segments():
    assert ir.segment_intake("kirim email to: a@x subject: s body: b") is None
    assert ir.build_segment_actions("buat task title: hanya satu") is None


def test_unclassifiable_segment_falls_back():
    text = "kirim email to: a@x subject: s body: b lalu halo dunia"
    assert ir.segment_intake(text) is None


def test_segment_without_any_required_field_falls_back():
    text = "kirim email to: a@x subject: s body: b lalu buat task berikutnya"
    assert ir.segment_intake(text) is None


def test_more_than_five_segments_falls_back():
    text = " lalu ".join(f"buat task title: t{i}" for i in range(6))
    assert ir.segment_intake(text) is None


# ---- bounded multi-action ----

EMAIL_THEN_TASK = (
    "kirim email to: budi@example.test\nsubject: Laporan\nbody: isi laporan "
    "lalu buat task title: Revisi laporan"
)

def test_email_then_task_produces_two_actions():
    actions = ir.build_segment_actions(EMAIL_THEN_TASK)
    assert actions == [
        {"action_id": "act-1", "action_type": "send_email",
         "params": {"to": "budi@example.test", "subject": "laporan", "body": "isi laporan"},
         "source_ref": {}},
        {"action_id": "act-2", "action_type": "create_task",
         "params": {"title": "revisi laporan", "description": ""},
         "source_ref": {}},
    ]


def test_task_then_meeting_with_timezone_label_canonicalized_per_segment():
    text = (
        "buat task title: Siapkan bahan lalu jadwal meeting "
        "title: Rapat koordinasi\nwhen: 2026-11-06 09:00\ntimezone: WIB"
    )
    actions = ir.build_segment_actions(text)
    assert [a["action_type"] for a in actions] == ["create_task", "create_calendar_event"]
    assert actions[1]["params"] == {
        "title": "rapat koordinasi", "when": "2026-11-06 09:00", "timezone": "Asia/Jakarta",
    }


def test_context_timezone_applies_to_calendar_segment():
    text = "buat task title: Bahan lalu meeting title: Rapat when: Jumat 09:00"
    actions = ir.build_segment_actions(text, base_fields={"timezone": "WIT"})
    assert actions[1]["params"]["timezone"] == "Asia/Jayapura"


def test_sentence_boundary_splits():
    text = "kirim email to: a@x\nsubject: s\nbody: b. buat task title: t"
    actions = ir.build_segment_actions(text)
    assert [a["action_type"] for a in actions] == ["send_email", "create_task"]


def test_incomplete_later_segment_reports_first_incomplete_questions():
    text = (
        "kirim email to: a@x subject: s body: b lalu "
        "jadwal meeting title: Rapat tindak lanjut"
    )
    segments = ir.segment_intake(text)
    assert segments is not None and len(segments) == 2
    assert ir.first_incomplete_questions(segments) == [
        {"field": "when", "question": "Isi when untuk create_calendar_event."}
    ]


def test_complete_segments_have_no_questions_and_max_five_allowed():
    text = " lalu ".join(f"buat task title: t{i}" for i in range(5))
    actions = ir.build_segment_actions(text)
    assert [a["action_id"] for a in actions] == [f"act-{i}" for i in range(1, 6)]
