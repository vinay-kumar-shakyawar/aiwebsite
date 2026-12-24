"""Callbacks, lead memory and pausing AI calls on a lead (synthetic data only)."""
import asyncio
from datetime import datetime, timedelta, timezone

from bson import ObjectId

from callbacks import callback_time, may_call_now, parse_local
from lead_memory import memory_text, remembered_answers
from tests.test_qualification_integration import isolated, seed

IST = {"timezone": "Asia/Kolkata", "calling_window": {"start": "09:30", "end": "19:00"}, "call_mode": "automatic"}


def utc(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


# ----------------------------------------------------------------------------- callbacks

def test_callback_is_placed_at_the_time_the_lead_asked_for():
    now = utc("2026-12-22T06:00")                      # 11:30 in India
    asked = parse_local("2026-12-22T18:00", IST)        # 6 pm local, after the 7 pm window? no: inside 08-21 quiet hours
    assert asked == utc("2026-12-22T12:30")
    assert callback_time(asked, now, IST) == asked


def test_callback_late_at_night_moves_to_the_next_calling_window():
    now = utc("2026-12-22T06:00")
    late = parse_local("2026-12-22T22:30", IST)
    at = callback_time(late, now, IST)
    assert at > late and at.astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%H:%M") == "09:30"


def test_callback_without_a_time_is_still_booked():
    now = utc("2026-12-22T06:00")
    assert callback_time(None, now, IST) == now + timedelta(hours=3)


def test_owner_can_keep_callbacks_inside_calling_hours():
    now = utc("2026-12-22T06:00")
    asked = parse_local("2026-12-22T20:00", IST)        # 8 pm: allowed as asked, but after the 7 pm window
    workflow = {**IST, "callback_hours": "calling_window"}
    assert callback_time(asked, now, IST) == asked
    assert callback_time(asked, now, workflow) != asked
    assert may_call_now(workflow, now) is False and may_call_now(IST, now) is True


# ----------------------------------------------------------------------------- lead memory

def test_answers_are_remembered_across_calls():
    first = remembered_answers({}, {"location": "Pune", "objections": ["Too costly"]}, ["budget"], True)
    second = remembered_answers(first, {"purchase_timeline": "soon"}, [], True)
    assert "Pune" in second["answers"]["location"] and second["objections"] == ["Too costly"]
    assert "purchase_timeline" in second["answers"] and second["pending_discussion"] == []


def test_memory_text_lists_notes_calls_and_next_step():
    text = memory_text({"stage": "Meeting", "known": {"City": "Pune"}, "calls": [{"when": "21 Dec 5:00 PM", "outcome": "talked", "summary": "Wants a demo"}],
                        "notes": [{"when": "22 Dec", "by": "Asha", "text": "Prefers WhatsApp"}], "objections": [], "booked": "",
                        "unknown": ["Budget"], "next_step": "Demo on Friday"})
    for part in ("Current stage: Meeting", "City: Pune", "Wants a demo", "Prefers WhatsApp", "Demo on Friday", "Still unknown: Budget"):
        assert part in text


# ----------------------------------------------------------------------------- pause AI on a lead

def test_pause_route_needs_the_workspace_and_stops_automatic_calls(monkeypatch):
    import httpx
    from fastapi import FastAPI
    from ai_salesperson import router
    from auth import create_access_token
    from plivo_calls import _start_qualification_call
    monkeypatch.setenv("JWT_SECRET", "synthetic-ai-salesperson-test-secret-only")

    async def run(db):
        ws, lead_id, _ = await seed(db)
        user_id, foreign_ws = ObjectId(), ObjectId()
        await db.users.insert_one({"_id": user_id, "email": "owner@example.test", "role": "user"})
        await db.workspaces.update_one({"_id": ObjectId(ws)}, {"$set": {"user_id": str(user_id)}})
        await db.workspaces.insert_one({"_id": foreign_ws, "user_id": str(ObjectId())})
        app = FastAPI()
        app.state.db = db
        app.include_router(router)
        url = f"/workspaces/{ws}/crm/ai-salesperson/leads/{lead_id}/paused"
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            assert (await client.put(url, json={"paused": True})).status_code == 401
            client.headers["Authorization"] = "Bearer " + create_access_token(str(user_id), "owner@example.test")
            foreign = await client.put(f"/workspaces/{foreign_ws}/crm/ai-salesperson/leads/{lead_id}/paused", json={"paused": True})
            assert foreign.status_code == 403
            missing = await client.put(f"/workspaces/{ws}/crm/ai-salesperson/leads/{ObjectId()}/paused", json={"paused": True})
            assert missing.status_code == 404
            assert (await client.put(url, json={"paused": True})).json() == {"paused": True}
            lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id)})
            assert lead["ai_paused"] is True and lead["ai_paused_reason"] == "Paused by a person"
            skipped = await _start_qualification_call(db, ws, lead_id, None, auto=True, raise_on_error=False)
            assert skipped["status"] == "skipped" and "paused" in skipped["reason"]
            assert (await client.put(url, json={"paused": False})).json() == {"paused": False}
            lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id)})
            assert lead["ai_paused"] is False and "ai_paused_reason" not in lead
    asyncio.run(isolated(run))
