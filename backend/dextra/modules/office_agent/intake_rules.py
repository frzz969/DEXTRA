"""Pure deterministic intake rules for the Office Agent (stdlib only).

Extracted from ``router.py`` so the rules are verifiable without FastAPI or
any ``dextra`` import. Semantics mirror the TS reference planner
(``packages/office-agent/src/decompose.ts``): deterministic, no LLM, text is
untrusted data -- nothing here executes an instruction from the text.

Single-sentence behavior (``classify_segment`` fallback included via
``classify``, ``extract_fields``, ``questions_for``) preserves the exact
pre-extraction router behavior. Multi-action segmentation is conservative:

* split on sentence/conjunction markers only;
* every segment must independently classify via an explicit keyword (the
  ``send_email`` default does NOT count) and extract at least one required
  field for its intent;
* at most 5 segments.

Otherwise callers fall back to the single-action behavior exactly.
Limitation: there is no multi-segment clarification state machine. When a
later segment is incomplete, questions come from the first incomplete
segment only; clarification answers are merged globally (see router).
"""
from __future__ import annotations

import re

REQUIRED = {
    "send_email": ["recipient", "subject", "body"],
    "create_task": ["title"],
    "create_calendar_event": ["title", "when"],
}

ALLOWED_TIMEZONES = {"Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"}
TIMEZONE_LABELS = {"WIB": "Asia/Jakarta", "WITA": "Asia/Makassar", "WIT": "Asia/Jayapura"}

MAX_SEGMENTS = 5

# Intent keyword groups in priority order: email, then task, then calendar.
_INTENT_KEYWORDS = (
    ("send_email", ("email", "mail", "kirim", "surat")),
    ("create_task", ("task", "tugas", "todo")),
    ("create_calendar_event", ("meeting", "jadwal", "calendar", "acara", "rapat")),
)

_PATTERNS = {
    "recipient": r"(?:to|kepada|recipient)\s*[:=]\s*([^\n,;]+)",
    "subject": r"(?:subject|subjek)\s*[:=]\s*([^\n]+)",
    "title": r"(?:title|judul)\s*[:=]\s*([^\n]+)",
    "when": r"(?:when|kapan|pada|at)\s*[:=]\s*([^\n]+)",
    "body": r"(?:body|isi)\s*[:=]\s*([^\n]+)",
    "timezone": r"(?:timezone|zona waktu|tz)\s*[:=]\s*([^\n,;]+)",
}

# Conservative separators: sentence end, semicolon, Indonesian sequencing.
_SPLIT_RE = re.compile(r"\.\s+|;\s*|\s+lalu\s+|\s+kemudian\s+|\s+dan\s+", re.IGNORECASE)


class InvalidTimezone(ValueError):
    """Raised when a timezone is outside the allowlist (router maps to 422)."""


def canonicalize_timezone(fields: dict) -> dict:
    """Normalize timezone if present; reject anything outside the allowlist."""
    raw = None
    for key in ("timezone", "time_zone", "tz"):
        if fields.get(key) not in (None, ""):
            raw = fields[key]
            break
    for key in ("time_zone", "tz"):
        fields.pop(key, None)
    if raw is None:
        fields.pop("timezone", None)
        return fields
    value = str(raw).strip()
    value = TIMEZONE_LABELS.get(value.upper(), value)
    value = next((tz for tz in ALLOWED_TIMEZONES if tz.lower() == value.lower()), value)
    if value not in ALLOWED_TIMEZONES:
        raise InvalidTimezone(f"timezone tidak diizinkan: {raw}")
    fields["timezone"] = value
    return fields


def classify_segment(text: str) -> str | None:
    """Explicit-keyword intent for one segment, or None (no default)."""
    low = text.lower()
    for intent, keywords in _INTENT_KEYWORDS:
        if any(k in low for k in keywords):
            return intent
    return None


def classify(text: str) -> str:
    """Legacy single-action classification (defaults to send_email)."""
    return classify_segment(text) or "send_email"


def extract_fields(text: str, fields: dict | None = None) -> dict:
    f = dict(fields or {})
    low = text.lower()
    for name, pattern in _PATTERNS.items():
        m = re.search(pattern, low)
        if m and name not in f:
            f[name] = m.group(1).strip()
    return f


def questions_for(intent: str, fields: dict) -> list[dict]:
    out = []
    for req in REQUIRED[intent]:
        if req not in fields or not fields.get(req):
            out.append({"field": req, "question": f"Isi {req} untuk {intent}."})
    return out


def split_segments(text: str) -> list[str]:
    parts = [p.strip() for p in _SPLIT_RE.split(text or "")]
    return [p for p in parts if p]


def segment_intake(text: str, base_fields: dict | None = None) -> list[dict] | None:
    """Return per-segment dicts, or None when single-action fallback applies.

    A segment is eligible only if it has an explicit intent and extracts at
    least one required field (a timezone from ``base_fields`` counts for a
    calendar segment only when it also extracts title/when). Incomplete but
    eligible segments are returned so the caller can ask clarification
    questions for the first incomplete one.
    """
    raw_parts = split_segments(text)
    if len(raw_parts) <= 1 or len(raw_parts) > MAX_SEGMENTS:
        return None
    base = dict(base_fields or {})
    segments: list[dict] = []
    for part in raw_parts:
        intent = classify_segment(part)
        if intent is None:
            return None
        fields = extract_fields(part, {})
        if not any(fields.get(req) for req in REQUIRED[intent]):
            return None
        # A context/text timezone valid for the whole request applies to
        # segments that carry no timezone of their own.
        if "timezone" not in fields and base.get("timezone") not in (None, ""):
            fields["timezone"] = base["timezone"]
        elif "timezone" not in fields:
            for key in ("time_zone", "tz"):
                if base.get(key) not in (None, ""):
                    fields[key] = base[key]
                    break
        canonicalize_timezone(fields)
        segments.append({
            "text": part,
            "intent": intent,
            "fields": fields,
            "questions": questions_for(intent, fields),
        })
    return segments


def first_incomplete_questions(segments: list[dict]) -> list[dict]:
    for seg in segments:
        if seg["questions"]:
            return list(seg["questions"])
    return []


def params_for(intent: str, fields: dict) -> dict:
    """Action params exactly as the single-action _build_plan built them."""
    if intent == "send_email":
        return {"to": fields.get("recipient", ""), "subject": fields.get("subject", ""), "body": fields.get("body", "")}
    if intent == "create_task":
        return {"title": fields.get("title", ""), "description": fields.get("body", "")}
    params = {"title": fields.get("title", ""), "when": fields.get("when", "")}
    if fields.get("timezone"):
        params["timezone"] = fields["timezone"]
    return params


def build_segment_actions(
    text: str,
    base_fields: dict | None = None,
    overlay_fields: dict | None = None,
) -> list[dict] | None:
    """Actions act-1..act-n for a multi-segment intake, or None to fall back.

    ``overlay_fields`` (clarification answers merged into the stored whole
    fields) only fill keys a segment did not extract itself, and are
    re-canonicalized per segment. Raises InvalidTimezone on a bad zone.
    """
    segments = segment_intake(text, base_fields)
    if segments is None:
        return None
    actions = []
    for idx, seg in enumerate(segments, start=1):
        fields = dict(seg["fields"])
        if overlay_fields:
            overlay = canonicalize_timezone(dict(overlay_fields))
            for key, value in overlay.items():
                if key not in fields and value not in (None, ""):
                    fields[key] = value
            canonicalize_timezone(fields)
        actions.append({
            "action_id": f"act-{idx}",
            "action_type": seg["intent"],
            "params": params_for(seg["intent"], fields),
            "source_ref": {},
        })
    return actions
