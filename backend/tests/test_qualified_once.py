"""A lead is qualified once. Later calls leave the Qualification answers alone but still act on DND, callbacks and
"not interested", and add a note from the agent who called. Fakes only: no Mongo, no call, no AI."""
import asyncio
from datetime import datetime, timezone

import pytest
from bson import ObjectId

import plivo_calls
import qualification_service as service
from qualification_engine import QualificationData
from tests.fake_mongo import FakeDb
from tests.test_qualification_engine import full_data

WORKFLOW = {"enabled": True, "call_mode": "automatic", "calling_window": {"start": "00:00", "end": "23:59"}, "timezone": "UTC",
            "max_attempts": 5, "callback_window": {"start": "00:00", "end": "23:59"}}
ANSWERS = {"budget": "INR 500,000", "requirement": "2BHK flat"}


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def world(monkeypatch):
    seen = {}

    async def extract(call, profile, model, business=None, workflow=None):
        seen["extracted_data"] = dict(call.extracted_data)
        return QualificationData.model_validate(call.extracted_data), 100, call.summary or "They spoke about the flat."

    async def workflow(db, ws_id):
        return dict(WORKFLOW)

    monkeypatch.setattr(service, "extract_facts", extract)
    monkeypatch.setattr(plivo_calls, "ensure_calling_workflow_config", workflow)
    db = FakeDb()
    ws = ObjectId()
    db.workspaces.docs.append({"_id": ws, "name": "Acme"})
    return db, str(ws), seen


def add_lead(db, ws_id, **extra):
    lead = {"_id": ObjectId(), "workspace_id": ws_id, "status": "new", "field_values": {"full_name": "Vinay", "phone": "+14155550123"},
            "phone": "+14155550123", "created_at": "2026-12-20T05:00:00+00:00", "lead_notes": [], **extra}
    db.crm_leads.docs.append(lead)
    return lead


def frozen_lead(db, ws_id, **extra):
    return add_lead(db, ws_id, status="proposal", qualified_once_at="2026-12-21T05:00:00+00:00",
                    qualification_data={"budget": {"value": 500000, "currency": "INR"}, "requirement": "2BHK flat"},
                    communication_summary={"answers": dict(ANSWERS)}, qualification_status="qualified", lead_status="QUALIFIED", **extra)


def add_session(db, ws_id, lead, call_id, **extra):
    session = {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(lead["_id"]), "provider": "plivo",
               "provider_identifiers": {"call_uuid": call_id}, "created_at": "2026-12-25T05:00:00+00:00", **extra}
    db.plivo_call_sessions.docs.append(session)
    return session


def result_of(db, ws_id, lead, payload):
    run(service.PlivoWebhookController(db).process(ws_id, str(lead["_id"]), payload))
    return next(doc for doc in db.crm_leads.docs if doc["_id"] == lead["_id"])


def test_first_answered_call_with_facts_sets_qualified_once(world):
    db, ws_id, _ = world
    lead = add_lead(db, ws_id)
    after = result_of(db, ws_id, lead, {"CallUUID": "c1", "CallStatus": "completed", "qualification_data": full_data()})
    assert after.get("qualified_once_at") and after.get("qualification_data")
    row = next(doc for doc in db.crew_activity.docs if doc["kind"] == "qualified")
    assert row["agent_role"] == "first_call" and "Vinay" in row["text"]


def test_answered_call_without_facts_does_not_freeze(world):
    db, ws_id, _ = world
    lead = add_lead(db, ws_id)
    after = result_of(db, ws_id, lead, {"CallUUID": "c1", "CallStatus": "completed", "qualification_data": {}})
    assert not after.get("qualified_once_at")


def test_later_call_keeps_answers_but_acts_on_dnd(world):
    db, ws_id, _ = world
    lead = frozen_lead(db, ws_id)
    add_session(db, ws_id, lead, "c2", crew_agent={"agent_id": "a1", "agent_name": "Ping", "agent_role": "follow_up"})
    after = result_of(db, ws_id, lead, {"CallUUID": "c2", "CallStatus": "completed", "summary": "Budget is now 3 lakh; stop calling me.",
                                        "qualification_data": {"budget": {"value": 300000, "currency": "INR"}, "dnd_requested": True}})
    assert after["qualification_data"] == {"budget": {"value": 500000, "currency": "INR"}, "requirement": "2BHK flat"}
    assert after["communication_summary"]["answers"] == ANSWERS
    assert after["qualified_once_at"] == "2026-12-21T05:00:00+00:00" and after["qualification_status"] == "qualified"
    assert after["do_not_call"] is True
    note = after["lead_notes"][-1]
    assert note["author"] == "Ping" and note["summary"]


def test_later_call_callback_still_scheduled(world):
    db, ws_id, _ = world
    lead = frozen_lead(db, ws_id)
    after = result_of(db, ws_id, lead, {"CallUUID": "c3", "CallStatus": "completed", "callback_requested": True,
                                        "qualification_data": {"budget": {"value": 300000, "currency": "INR"}}})
    assert after["qualification_call"]["status"] == "scheduled" and after["qualification_call"]["trigger_mode"] == "callback"
    assert after["communication_summary"]["answers"] == ANSWERS


def test_later_call_unqualified_does_not_move_to_lost(world):
    db, ws_id, _ = world
    lead = frozen_lead(db, ws_id)
    after = result_of(db, ws_id, lead, {"CallUUID": "c4", "CallStatus": "completed", "qualification_data": {"product_fit": False}})
    assert after["status"] == "proposal"


def test_later_call_not_interested_moves_to_lost(world):
    db, ws_id, _ = world
    lead = frozen_lead(db, ws_id)
    after = result_of(db, ws_id, lead, {"CallUUID": "c5", "CallStatus": "completed", "qualification_data": {"not_interested": True}})
    assert after["status"] == "lost" and after["communication_summary"]["answers"] == ANSWERS


def test_memory_v2_ignores_agent_variables(world):
    db, ws_id, seen = world
    lead = add_lead(db, ws_id)
    add_session(db, ws_id, lead, "c6", payload_mode="memory_v2")
    result_of(db, ws_id, lead, {"CallUUID": "c6", "CallStatus": "completed", "qualification_data": {"budget": {"value": 10000000, "currency": "INR"}}})
    assert seen["extracted_data"] == {}


def test_note_author_is_placing_agent(world):
    db, ws_id, _ = world
    lead = add_lead(db, ws_id)
    add_session(db, ws_id, lead, "c7", crew_agent={"agent_id": "a1", "agent_name": "Ping", "agent_role": "follow_up"})
    after = result_of(db, ws_id, lead, {"CallUUID": "c7", "CallStatus": "no-answer"})
    assert after["lead_notes"][-1]["author"] == "Ping"
    row = db.crew_activity.docs[-1]
    assert row["agent_name"] == "Ping" and row["kind"] == "call_result"


def test_frozen_updates_unit():
    from qualification_engine import LeadStatus
    lead = {"communication_summary": {"answers": dict(ANSWERS), "latest_summary": "old"}}
    updates = {"qualification_data": {"x": 1}, "qualification_score": 90, "lead_status": "QUALIFIED", "status": "ai_qualified",
               "communication_summary": {"answers": {"budget": "new"}, "latest_summary": "new"}, "do_not_call": True}

    class Result:
        lead_status = LeadStatus.QUALIFIED
    kept = service.frozen_updates(dict(updates), lead, QualificationData(), Result())
    assert "qualification_data" not in kept and "qualification_score" not in kept and "lead_status" not in kept and "status" not in kept
    assert kept["communication_summary"] == {"answers": ANSWERS, "latest_summary": "new"} and kept["do_not_call"] is True


def test_frozen_lead_in_contacted_does_not_move_to_qualified_or_change_its_tab(world):
    db, ws_id, _ = world
    old_q = {"qualification_status": "qualified", "qualification_category": "warm", "qualification_score": 61,
             "engine_result": {"lead_status": "QUALIFIED", "lead_temperature": "WARM", "qualification_score": 61}}
    lead = frozen_lead(db, ws_id, qualification_call=old_q, tags=["Warm Lead"], ai_tags=["Warm Lead"])
    lead["communication_summary"].update({"qualification_score": 61, "qualification_category": "warm"})
    lead["status"] = "contacted"
    after = result_of(db, ws_id, lead, {"CallUUID": "c3", "CallStatus": "completed", "qualification_data": full_data()})
    assert after["status"] == "contacted"
    assert "Hot Lead" not in after["tags"] and "Warm Lead" in after["tags"]
    q = after["qualification_call"]
    assert q["qualification_score"] == 61 and q["qualification_category"] == "warm"
    assert q["engine_result"]["lead_temperature"] == "WARM" and q["latest_engine_result"]
    assert after["communication_summary"]["qualification_score"] == 61
    assert after["communication_summary"]["qualification_category"] == "warm"


def test_frozen_lead_never_moves_to_ai_qualified(world, monkeypatch):
    import lead_progress
    db, ws_id, _ = world
    monkeypatch.setattr(lead_progress, "call_stage", lambda result, keys=None: "ai_qualified")
    monkeypatch.setattr(lead_progress, "call_tags", lambda result: ["Hot Lead", "Qualified", "Callback Requested"])
    lead = frozen_lead(db, ws_id)
    lead["status"] = "contacted"
    after = result_of(db, ws_id, lead, {"CallUUID": "c4", "CallStatus": "completed", "qualification_data": full_data()})
    assert after["status"] == "contacted"
    assert "Hot Lead" not in after["tags"] and "Callback Requested" in after["tags"]


def test_stop_calling_is_heard_even_when_extraction_finds_nothing():
    said = "agent: Hello, is this Vinay?\nuser: Yes. Please stop calling me, I am not looking anymore."
    assert service.asked_not_to_be_called(said) is True
    assert service.asked_not_to_be_called("agent: I will not call you again.\nuser: okay call me tomorrow evening") is False


def test_memory_v2_stop_calling_sets_do_not_call_without_the_llm(world):
    db, ws_id, _ = world
    lead = frozen_lead(db, ws_id)
    add_session(db, ws_id, lead, "c7", payload_mode="memory_v2")
    after = result_of(db, ws_id, lead, {"CallUUID": "c7", "CallStatus": "completed",
                                        "transcript": "agent: Hello Vinay.\nuser: Don't call me again please."})
    assert after["do_not_call"] is True
    assert after["qualification_data"] == {"budget": {"value": 500000, "currency": "INR"}, "requirement": "2BHK flat"}
