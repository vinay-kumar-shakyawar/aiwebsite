"""The lead's whole story, newest first, as the lead_memory input of every memory_v2 call."""
import asyncio

from bson import ObjectId

import lead_memory
from tests.fake_mongo import FakeDb

STATES = [{"key": "new", "label": "New"}, {"key": "contacted", "label": "Contacted"}, {"key": "proposal", "label": "Proposal"}]


def run(coro):
    return asyncio.run(coro)


def make_lead(**extra):
    return {"_id": ObjectId(), "status": "proposal", "created_at": "2026-12-20T05:00:00+00:00", "source": "Meta form",
            "field_values": {"full_name": "Vinay"},
            "communication_summary": {"answers": {"requirement": "2BHK flat", "budget": "INR 5,000,000"}},
            "stage_history": [{"from": "new", "to": "contacted", "by": "AI", "at": "2026-12-21T05:00:00+00:00"},
                              {"from": "contacted", "to": "proposal", "by": "Owner", "at": "2026-12-24T05:00:00+00:00"}],
            "lead_notes": [{"body": "Prefers evening calls", "author": "Owner", "created_at": "2026-12-22T05:00:00+00:00"},
                           {"body": "Asked for brochure", "author": "Owner", "created_at": "2026-12-23T05:00:00+00:00"},
                           {"summary": "Email sent: Your brochure", "created_at": "2026-12-23T06:00:00+00:00"}],
            **extra}


def session(db, ws_id, lead, when, transcript, summary="", outcome="CONNECTED", agent="Qualification agent"):
    db.plivo_call_sessions.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(lead["_id"]), "created_at": when, "started_at": when,
                                        "crew_agent": {"agent_name": agent}, "summary": summary, "transcript": transcript,
                                        "engine_result": {"call_outcome": outcome}})


def test_journey_newest_first_and_sections():
    db, ws_id, lead = FakeDb(), str(ObjectId()), make_lead()
    session(db, ws_id, lead, "2026-12-21T05:00:00+00:00", "OLDER TRANSCRIPT: I need a 2BHK", "Needs a 2BHK")
    session(db, ws_id, lead, "2026-12-24T05:00:00+00:00", "NEWER TRANSCRIPT: send the proposal", "Wants the proposal", agent="Ping")
    text = run(lead_memory.lead_journey_text(db, ws_id, lead, {"states": STATES}, {}))
    assert text.startswith("LEAD MEMORY (newest first")
    assert "Entered the pipeline:" in text and "Meta form" in text and "Current stage: Proposal" in text
    assert "2BHK flat" in text and "Contacted -> Proposal" in text
    assert text.index("NEWER TRANSCRIPT") < text.index("OLDER TRANSCRIPT") and "Ping" in text
    assert text.index("Asked for brochure") < text.index("Prefers evening calls")
    assert "Your brochure" in text


def test_journey_limit_keeps_newest_call():
    db, ws_id, lead = FakeDb(), str(ObjectId()), make_lead()
    for day in range(40):
        session(db, ws_id, lead, f"2026-11-{day % 28 + 1:02d}T{day // 28:02d}:00:00+00:00", f"CALL{day:02d} " + "x" * 2000)
    newest = max(db.plivo_call_sessions.docs, key=lambda doc: doc["created_at"])
    oldest = min(db.plivo_call_sessions.docs, key=lambda doc: doc["created_at"])
    journey = run(lead_memory.build_journey(db, ws_id, lead, STATES))
    text = lead_memory.journey_text(journey)
    assert len(text) <= 12000
    assert newest["transcript"] in text
    assert oldest["transcript"] not in text
    assert "2BHK flat" in text


def test_journey_text_never_raises():
    class Broken:
        def find(self, *args, **kwargs):
            raise RuntimeError("down")

    class Db:
        plivo_call_sessions = Broken()

    assert run(lead_memory.lead_journey_text(Db(), "ws", make_lead())) == ""
