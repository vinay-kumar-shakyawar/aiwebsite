"""Lead memory: what has happened with a lead so far, for the next call.

Built fresh when a call starts, from the lead record and its call sessions, so it is never out of date and nothing
has to remember to refresh it: the stage, what the lead told us (earlier answers and judged criteria), the last calls
with their outcome and summary, the team's latest notes, objections, the next call already booked and what is still
unknown. It is placed in ``lead_context`` for every voice agent, as reference data.

``remembered_answers`` is the other half: after each call it saves what was learned onto
``communication_summary`` (answers, objections, what is still to discuss), which the next call reads.
"""
from datetime import datetime, timezone

MAX_NOTES, MAX_CALLS, MAX_OBJECTIONS = 4, 3, 8
FACT_LABELS = {"requirement": "Requirement", "budget": "Budget", "location": "Location", "purchase_timeline": "Timeline",
               "buying_intent": "Buying intent", "decision_maker_status": "Decision maker", "product_fit": "Fits what we sell",
               "eligibility": "Can afford it", "preferences": "Preferences"}
OUTCOMES = {"CONNECTED": "talked", "CALLBACK_REQUESTED": "talked, asked for a callback", "NO_ANSWER": "no answer", "BUSY": "busy",
            "SWITCHED_OFF": "phone switched off", "UNREACHABLE": "unreachable", "TECHNICAL_ISSUE": "call failed", "DROPPED_CALL": "call dropped",
            "DND_REQUESTED": "asked not to be called", "WRONG_NUMBER": "wrong number", "INVALID_NUMBER": "invalid number"}
CALL_NOTE_SOURCES = {"call_agent", "lead_context_agent", "sarvam_inbound"}
SYSTEM_AUTHORS = {"qualification engine", "system"}


def _text(value, limit=300):
    return " ".join(str(value or "").split())[:limit]


def _budget(value):
    if not isinstance(value, dict):
        return _text(value, 80)
    currency = value.get("currency") or ""
    if value.get("value") is not None:
        return f"{currency} {value['value']:,.0f}".strip()
    if value.get("min") is not None and value.get("max") is not None:
        return f"{currency} {value['min']:,.0f} to {value['max']:,.0f}".strip()
    if value.get("min") is not None:
        return f"at least {currency} {value['min']:,.0f}".strip()
    if value.get("max") is not None:
        return f"up to {currency} {value['max']:,.0f}".strip()
    return ""


def fact_text(key, value):
    """A known fact as short text, or "" when it is unknown."""
    if value is None or value == "" or value == [] or value == {}:
        return ""
    if key == "budget":
        return _budget(value)
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, list):
        return _text(", ".join(_text(item, 80) for item in value if _text(item, 80)), 200)
    return _text(str(value).replace("_", " "), 200)


def remembered_answers(summary, data, missing, talked):
    """communication_summary fields after a call: earlier answers kept, new facts added, unknowns listed."""
    summary = summary or {}
    answers = dict(summary.get("answers") or {}) if isinstance(summary.get("answers"), dict) else {}
    data = data or {}
    for key in FACT_LABELS:
        text = fact_text(key, data.get(key))
        if text:
            answers[key] = text
    for key, value in (data.get("attributes") or {}).items():
        text = fact_text(key, value)
        if text and isinstance(key, str):
            answers[key[:60]] = text
    objections = [_text(item, 160) for item in [*(summary.get("objections") or []), *(data.get("objections") or [])] if _text(item, 160)]
    objections = list(dict.fromkeys(objections))[-MAX_OBJECTIONS:]
    pending = [_text(str(item).replace("_", " "), 120) for item in missing or [] if _text(item, 120)] if talked else list(summary.get("pending_discussion") or [])
    return {"answers": answers, "objections": objections, "pending_discussion": pending}


def _when(value, zone=None):
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return ""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    if zone:
        moment = moment.astimezone(zone)
    return f"{moment.day} {moment.strftime('%b')} {moment.strftime('%I:%M %p').lstrip('0')}"


def human_notes(notes):
    """The team's and the AI's written notes, newest last; call-status notes are left out (the calls are listed separately)."""
    kept = []
    for note in notes or []:
        if not isinstance(note, dict) or not _text(note.get("body")):
            continue
        if note.get("source") in CALL_NOTE_SOURCES or note.get("call_id") or note.get("call_uuid") or note.get("session_id"):
            continue
        if str(note.get("author") or "").strip().lower() in SYSTEM_AUTHORS:
            continue
        kept.append(note)
    return kept[-MAX_NOTES:]


async def build_memory(db, ws_id, lead, states=None, zone=None):
    """Everything the next call should know about this lead, as plain data."""
    lead = lead or {}
    summary = lead.get("communication_summary") or {}
    labels = {state.get("key"): state.get("label") for state in states or [] if state.get("key")}
    stage = lead.get("status") or "new"
    sessions = await db.plivo_call_sessions.find({"workspace_id": ws_id, "lead_id": str(lead.get("_id"))}).sort("created_at", -1).limit(20).to_list(20)
    calls = []
    for session in sessions:
        result = session.get("engine_result") or {}
        if not result.get("call_outcome"):
            continue
        calls.append({"when": _when(session.get("started_at") or session.get("created_at"), zone),
                      "outcome": OUTCOMES.get(result["call_outcome"], result["call_outcome"].replace("_", " ").lower()),
                      "summary": _text(result.get("conversation_summary") or result.get("qualification_reason"), 300)})
        if len(calls) >= MAX_CALLS:
            break
    known = {FACT_LABELS.get(key, str(key).replace("_", " ").capitalize()): _text(value, 200)
             for key, value in (summary.get("answers") or {}).items() if _text(value, 200)} if isinstance(summary.get("answers"), dict) else {}
    unknown = [_text(item, 120) for item in summary.get("pending_discussion") or [] if _text(item, 120)]
    for result in (lead.get("criteria_results") or {}).values():
        if not isinstance(result, dict) or not result.get("label"):
            continue
        if result.get("status") in {"met", "likely", "not_met"} and _text(result.get("value"), 200):
            known[_text(result["label"], 80)] = _text(result.get("value"), 200) + (" (likely)" if result.get("status") == "likely" else "")
        elif result.get("status") == "unknown":
            unknown.append(_text(result["label"], 120))
    q = lead.get("qualification_call") or {}
    booked = ""
    if q.get("status") == "scheduled" and q.get("scheduled_for"):
        booked = f"{'Callback the lead asked for' if q.get('trigger_mode') == 'callback' else 'Next call'} at {_when(q['scheduled_for'], zone)}"
    return {
        "stage": labels.get(stage) or str(stage).replace("_", " "),
        "known": known,
        "calls": calls,
        "notes": [{"when": _when(note.get("created_at"), zone), "by": _text(note.get("author"), 40), "text": _text(note.get("body"), 300)} for note in human_notes(lead.get("lead_notes"))],
        "objections": [_text(item, 160) for item in summary.get("objections") or [] if _text(item, 160)][-5:],
        "booked": booked,
        "unknown": list(dict.fromkeys(unknown))[:8],
        "next_step": _text((lead.get("qualification_assessment") or {}).get("next_step"), 200),
    }


def memory_text(memory):
    """The memory as the lines placed in lead_context."""
    if not memory:
        return ""
    lines = ["WHAT HAS HAPPENED WITH THIS LEAD (continue from here; never re-ask what is already known):", f"Current stage: {memory['stage']}"]
    if memory.get("known"):
        lines.append("Known about the lead:")
        lines.extend(f"- {label}: {value}" for label, value in memory["known"].items())
    if memory.get("calls"):
        lines.append("Earlier calls, latest first:")
        lines.extend(f"- {call['when']}, {call['outcome']}" + (f": {call['summary']}" if call.get("summary") else "") for call in memory["calls"])
    else:
        lines.append("Earlier calls: none, this is the first conversation.")
    if memory.get("notes"):
        lines.append("Notes from the team, latest last:")
        lines.extend(f"- {note['when']} ({note['by']}): {note['text']}" if note.get("by") else f"- {note['when']}: {note['text']}" for note in memory["notes"])
    if memory.get("objections"):
        lines.append("Objections raised before: " + "; ".join(memory["objections"]))
    if memory.get("next_step"):
        lines.append(f"Next step agreed last time: {memory['next_step']}")
    if memory.get("booked"):
        lines.append(f"Booked: {memory['booked']}")
    if memory.get("unknown"):
        lines.append("Still unknown: " + ", ".join(memory["unknown"]))
    return "\n".join(lines)


async def lead_memory_text(db, ws_id, lead, settings=None, workflow=None):
    """memory_text for a lead, with stage names and the workspace's time zone. Never raises."""
    try:
        from callbacks import zone_of
        return memory_text(await build_memory(db, ws_id, lead, (settings or {}).get("states") or [], zone_of(workflow)))
    except Exception:
        import logging
        logging.getLogger("lead_memory").exception("Lead memory could not be built for lead %s", (lead or {}).get("_id"))
        return ""


# Until the full journey builder lands, the whole-story reader serves the call memory.
lead_journey_text = lead_memory_text
