"""What happened with a lead so far, in a few short lines for AI Insights.

The headline is counted from the call records ("Called 4 times, no answer yet: 2 not answered, 1 busy, 1 failed").
Each answered call gets one or two sentences that the AI writes once from its transcript and keeps on the call,
so it is never rewritten. When the AI is unavailable the call says so instead of guessing.
"""
import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request

router = APIRouter(prefix="/workspaces/{ws_id}/sales/leads/{lead_id}", tags=["Sales leadership"])
logger = logging.getLogger(__name__)

SESSIONS = "plivo_call_sessions"
ANSWERED = {"CONNECTED", "CALLBACK_REQUESTED", "DND_REQUESTED", "WRONG_NUMBER"}
MISSED = {"NO_ANSWER": "not answered", "BUSY": "busy", "SWITCHED_OFF": "switched off", "UNREACHABLE": "unreachable",
          "DROPPED_CALL": "dropped", "TECHNICAL_ISSUE": "failed", "INVALID_NUMBER": "invalid number"}
STATUS_MISSED = {"no_answer": "not answered", "busy": "busy", "failed": "failed", "canceled": "cancelled", "cancelled": "cancelled"}
SHORT_CALL_SECONDS = 15       # an answered call shorter than this had no real conversation
RETRY_SUMMARY_AFTER = timedelta(hours=1)
SYSTEM = """You summarise one sales phone call for the business owner, in English, whatever language the call was in.
Write one or two short plain sentences: what the lead said they need, anything that holds them back, and what was agreed next.
Use only what the transcript says. If the lead barely spoke, say that. Never invent a budget, date or promise.
Return JSON: {"summary": "..."}"""


def seconds(value):
    try:
        return max(0.0, float(value or 0))
    except (TypeError, ValueError):
        return 0.0


def call_result(session):
    """('answered' | 'missed' | 'open', label). 'open' is a call still ringing or with no result yet."""
    outcome = str(((session.get("engine_result") or {}).get("call_outcome")) or "").upper()
    status = str(session.get("status") or session.get("call_status") or "").lower()
    if outcome in ANSWERED or status in {"completed", "callback_requested"} and outcome not in MISSED:
        talked = seconds(session.get("duration")) >= SHORT_CALL_SECONDS and len(str(session.get("transcript") or "")) > 40
        return ("answered", "answered") if talked else ("missed", "picked up, no conversation")
    if outcome in MISSED:
        return "missed", MISSED[outcome]
    if status in STATUS_MISSED:
        return "missed", STATUS_MISSED[status]
    return "open", "in progress"


def plural(count, word):
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def headline(results):
    """One line from the call records alone."""
    done = [label for kind, label in results if kind != "open"]
    if not done:
        return "No calls yet." if not results else "The first call is in progress."
    answered = sum(1 for kind, _ in results if kind == "answered")
    missed = [label for kind, label in results if kind == "missed"]
    counts = {}
    for label in missed:
        counts[label] = counts.get(label, 0) + 1
    breakdown = ", ".join(f"{count} {label}" for label, count in counts.items())
    if not answered:
        return f"Called {plural(len(done), 'time')}, no conversation yet: {breakdown}."
    tail = f", after {plural(len(missed), 'call')} that did not connect" if missed else ""
    return f"Spoke {'once' if answered == 1 else f'{answered} times'}{tail}."


def minutes(value):
    total = round(seconds(value))
    return f"{total // 60} min {total % 60:02d} s" if total >= 60 else f"{total} s"


async def summarise(db, session, model_id):
    """The call's saved summary, or a new one written once from its transcript. None when the AI is unavailable."""
    if session.get("story_summary"):
        return session["story_summary"]
    failed = session.get("story_failed_at")
    if failed and datetime.fromisoformat(failed) > datetime.now(timezone.utc) - RETRY_SUMMARY_AFTER:
        return None
    from llm_service import generate_json
    try:
        output = await asyncio.wait_for(generate_json(model_id, SYSTEM, json.dumps({"transcript": str(session.get("transcript"))[:12000]}, ensure_ascii=False),
                                                      temperature=0.2, max_tokens=400), timeout=40)
        text = " ".join(str((output or {}).get("summary") or "").split())[:400]
    except Exception:
        logger.warning("lead_story_summary_failed", extra={"session_id": str(session["_id"])}, exc_info=True)
        text = ""
    if not text:
        await db[SESSIONS].update_one({"_id": session["_id"]}, {"$set": {"story_failed_at": datetime.now(timezone.utc).isoformat()}})
        return None
    await db[SESSIONS].update_one({"_id": session["_id"]}, {"$set": {"story_summary": text}, "$unset": {"story_failed_at": ""}})
    return text


def emails_sent(lead):
    notes = [note for note in lead.get("lead_notes") or [] if str(note.get("summary") or "").startswith("Email sent")]
    notes.sort(key=lambda note: str(note.get("created_at") or ""))
    return {"count": len(notes), "last_subject": notes[-1]["summary"].split(":", 1)[-1].strip() if notes else "",
            "last_at": notes[-1].get("created_at") if notes else None}


async def lead_story(db, ws, lead, conversations=3):
    fields = {"status": 1, "call_status": 1, "created_at": 1, "started_at": 1, "duration": 1, "transcript": 1,
              "engine_result.call_outcome": 1, "story_summary": 1, "story_failed_at": 1}
    sessions = await db[SESSIONS].find({"workspace_id": str(ws["_id"]), "lead_id": str(lead["_id"])}, fields).sort("created_at", 1).to_list(200)
    results = [call_result(session) for session in sessions]
    talks = [session for session, (kind, _) in zip(sessions, results) if kind == "answered"][-conversations:]
    summaries = await asyncio.gather(*(summarise(db, session, ws.get("model_id")) for session in talks))
    last = next((session for session, (kind, _) in zip(reversed(sessions), reversed(results)) if kind != "open"), None)
    return {
        "headline": headline(results),
        "calls": sum(1 for kind, _ in results if kind != "open"),
        "answered": sum(1 for kind, _ in results if kind == "answered"),
        "last_call_at": (last or {}).get("started_at") or (last or {}).get("created_at"),
        "conversations": [{"at": session.get("started_at") or session.get("created_at"), "duration": minutes(session.get("duration")),
                           "summary": summary} for session, summary in reversed(list(zip(talks, summaries)))],
        "emails": emails_sent(lead),
    }


@router.get("/story")
async def story(ws_id: str, lead_id: str, request: Request):
    from sales_leadership import access
    db, ws = await access(request, ws_id)
    if not ObjectId.is_valid(lead_id):
        raise HTTPException(404, "Lead not found")
    lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id), "workspace_id": ws_id, "deleted_at": None}, {"lead_notes": 1})
    if not lead:
        raise HTTPException(404, "Lead not found")
    return await lead_story(db, ws, lead)
