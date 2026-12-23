"""Callbacks, lead memory, scoring criteria, the calling playbook and the post-call assessment (synthetic data only)."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from bson import ObjectId

import call_assessment
import qualification_service as service
from callbacks import callback_time, may_call_now, parse_local
from lead_memory import memory_text, remembered_answers
from playbook import checked, objective_text, pick, template
from qualification_criteria import TEMPLATE, CriteriaConfig, config_of, engagement, merge_results, score
from qualification_engine import QualificationData
from tests.test_qualification_integration import isolated, seed

IST = {"timezone": "Asia/Kolkata", "calling_window": {"start": "09:30", "end": "19:00"}, "call_mode": "automatic"}
STATES = [{"key": "new", "label": "New", "order": 0}, {"key": "ai_qualified", "label": "AI qualified", "order": 1},
          {"key": "meeting", "label": "Meeting", "order": 2}, {"key": "proposal", "label": "Proposal", "order": 3},
          {"key": "won", "label": "Won", "order": 4}, {"key": "lost", "label": "Lost", "order": 5}]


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


# ----------------------------------------------------------------------------- scoring criteria

def test_template_criteria_score_and_status():
    config = config_of({})
    all_met = {item["key"]: {"status": "met"} for item in config["criteria"]}
    total, parts, status = score(config, all_met, 1.0)
    assert total == 100 and status == "qualified" and parts[-1]["key"] == "engagement"
    failed_must = {**all_met, "need": {"status": "not_met"}}
    assert score(config, failed_must, 1.0)[2] == "not_qualified"
    mostly_unknown = {"need": {"status": "met"}}
    assert score(config, mostly_unknown, 1.0)[2] == "more_info"


def test_owner_criteria_are_validated():
    with pytest.raises(ValueError):
        CriteriaConfig.model_validate({"criteria": [{"label": "Agency owner", "weight": 0}]})
    config = CriteriaConfig.model_validate({"criteria": [{"label": "Agency owner", "weight": 50}, {"label": "Agency owner", "weight": 50}]})
    assert [item.key for item in config.criteria] == ["agency_owner", "agency_owner_2"]


def test_unknown_never_wipes_what_an_earlier_call_learned():
    first = merge_results({}, {"budget": {"status": "likely", "value": "about 50k"}}, "t1")
    second = merge_results(first, {"budget": {"status": "unknown"}, "need": {"status": "met"}}, "t2")
    assert second["budget"]["status"] == "likely" and second["need"]["at"] == "t2"


def test_engagement_rewards_picking_up_and_talking():
    assert engagement(1, 1, "high", 240, True) == 1.0
    assert engagement(1, 4, "low", 20, False) < 0.3


# ----------------------------------------------------------------------------- playbook

def test_template_follows_the_workspace_stages():
    playbook = template(STATES)
    stages = [item["stage"] for item in playbook["scenarios"]]
    assert stages == ["new", "ai_qualified", "meeting", "proposal"]  # won and lost are never called
    first = playbook["scenarios"][0]
    assert first["assess_criteria"] and {o["kind"] for o in first["outcomes"]} >= {"advance", "stay", "handoff", "lost"}
    assert next(o for o in first["outcomes"] if o["key"] == "next_step_agreed")["move_to"] == "meeting"
    follow = pick(playbook, "meeting")
    assert not follow["assess_criteria"] and next(o for o in follow["outcomes"] if o["kind"] == "advance")["move_to"] == "proposal"


def test_playbook_drops_unknown_stages_and_targets():
    playbook = checked({"scenarios": [
        {"stage": "nowhere", "title": "x", "objective": "x", "outcomes": [{"label": "a"}]},
        {"stage": "meeting", "title": "Book", "objective": "Book it", "outcomes": [{"label": "Go", "kind": "advance", "move_to": "mars"}]},
    ]}, STATES)
    assert len(playbook["scenarios"]) == 1 and playbook["scenarios"][0]["outcomes"][0]["kind"] == "stay"


def test_objective_text_carries_criteria_and_outcomes():
    scenario = template(STATES)["scenarios"][0]
    text = objective_text(scenario, config_of({}), reason="New enquiry from the website")
    assert "CALL OBJECTIVE" in text and "Real need (must-have)" in text and "HOW THIS CALL CAN END" in text and "New enquiry" in text


# ----------------------------------------------------------------------------- assessment rules

def assessment(outcome, criteria=None):
    return {"outcome": outcome, "criteria": criteria or {}, "outputs": {}, "summary": "Talked", "next_step": "", "meeting": {},
            "objections": [], "engaged": "high", "asked_questions": True}


def test_quotes_not_in_the_transcript_are_dropped():
    scenario = template(STATES)["scenarios"][0]
    output = {"outcome": "qualified", "criteria": {"need": {"status": "met", "value": "wants leads", "quote": "we need more leads"},
                                                   "budget": {"status": "met", "value": "50k", "quote": "I will pay 50k"}}}
    cleaned = call_assessment.clean(output, scenario, config_of({}), "Agent: hi. Lead: we need more leads for the shop.")
    assert cleaned["criteria"]["need"]["status"] == "met" and cleaned["criteria"]["budget"]["status"] == "unknown"


def test_qualified_lead_moves_to_the_agreed_next_stage():
    config = config_of({})
    scenario = template(STATES)["scenarios"][0]
    met = {item["key"]: {"status": "met", "value": "yes"} for item in config["criteria"]}
    decision = call_assessment.decide(scenario, assessment("next_step_agreed", met), config, {}, 1.0, "t", STATES)
    assert decision["move_to"] == "meeting" and decision["assessment"]["score"] == 100 and decision["notify"]
    no_step = call_assessment.decide(scenario, assessment("needs_time", met), config, {}, 1.0, "t", STATES)
    assert no_step["move_to"] == "ai_qualified"


def test_score_decides_when_the_lead_is_not_a_fit():
    config = config_of({})
    scenario = template(STATES)["scenarios"][0]
    decision = call_assessment.decide(scenario, assessment("needs_time", {"need": {"status": "not_met"}}), config, {}, 0.5, "t", STATES)
    assert decision["move_to"] == "lost" and decision["assessment"]["status"] == "not_qualified"


def test_follow_up_call_never_requalifies():
    scenario = pick(template(STATES), "meeting")
    decision = call_assessment.decide(scenario, assessment("advanced"), None, {}, 1.0, "t", STATES)
    assert decision["move_to"] == "proposal" and decision["criteria_results"] is None and "score" not in decision["assessment"]
    handoff = call_assessment.decide(scenario, assessment("wants_person"), None, {}, 1.0, "t", STATES)
    assert handoff["handoff"] and handoff["move_to"] == ""


# ----------------------------------------------------------------------------- the whole call, AI salesperson on

@pytest.fixture
def ai_reads_the_call(monkeypatch):
    async def extract(call, profile, model, business=None, workflow=None):
        return QualificationData.model_validate(call.extracted_data), 100, call.summary
    monkeypatch.setattr(service, "extract_facts", extract)
    answers = {}

    async def generate_json(model_id, system, prompt, **kwargs):
        return answers["next"]
    import llm_service
    monkeypatch.setattr(llm_service, "generate_json", generate_json)
    return answers


def test_follow_up_call_moves_stage_and_keeps_the_qualification(ai_reads_the_call):
    async def run(db):
        ws, lead_id, _ = await seed(db)
        await db.workspaces.update_one({"_id": ObjectId(ws)}, {"$set": {"ai_salesperson": {"enabled": True}}})
        from crm import ensure_crm_settings
        stages = [state["key"] for state in (await ensure_crm_settings(db, ws))["states"]]
        assert "meeting" in stages and "proposal" in stages
        await db.crm_leads.update_one({"_id": ObjectId(lead_id)}, {"$set": {"status": "meeting", "qualification_score": 82, "qualification_status": "qualified"}})
        ai_reads_the_call["next"] = {"outcome": "advanced", "summary": "Agreed to receive the proposal", "next_step": "Send proposal today", "engaged": "high"}
        payload = {"CallUUID": "follow-1", "CallStatus": "completed", "transcript": "Agent: shall we send the proposal? Lead: yes please send it."}
        await service.PlivoWebhookController(db).process(ws, lead_id, payload)
        lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id)})
        assert lead["status"] == "proposal"
        assert lead["qualification_score"] == 82 and lead["qualification_status"] == "qualified"
        assert lead["qualification_assessment"]["outcome"] == "advanced" and lead["qualification_assessment"]["next_step"] == "Send proposal today"
        assert await db.tasks.count_documents({"source": "ai_salesperson", "lead_id": lead_id}) == 1  # the advance outcome notifies
    asyncio.run(isolated(run))


def test_handoff_pauses_ai_calls_on_the_lead(ai_reads_the_call):
    async def run(db):
        ws, lead_id, _ = await seed(db)
        await db.workspaces.update_one({"_id": ObjectId(ws)}, {"$set": {"ai_salesperson": {"enabled": True}}})
        ai_reads_the_call["next"] = {"outcome": "wants_person", "summary": "Asked to speak to the owner", "engaged": "medium"}
        payload = {"CallUUID": "handoff-1", "CallStatus": "completed", "transcript": "Lead: can I talk to the owner directly?"}
        await service.PlivoWebhookController(db).process(ws, lead_id, payload)
        lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id)})
        assert lead["ai_paused"] is True and lead["status"] == "new"
        task = await db.tasks.find_one({"source": "ai_salesperson", "lead_id": lead_id})
        assert task["action_type"] == "HANDOFF"
        from plivo_calls import _start_qualification_call
        skipped = await _start_qualification_call(db, ws, lead_id, None, auto=True, raise_on_error=False)
        assert skipped["status"] == "skipped" and "paused" in skipped["reason"]
    asyncio.run(isolated(run))


def test_switch_off_keeps_the_old_qualification_flow(ai_reads_the_call):
    async def run(db):
        ws, lead_id, _ = await seed(db)
        ai_reads_the_call["next"] = {"outcome": "wants_person"}
        payload = {"CallUUID": "old-1", "CallStatus": "completed", "transcript": "Lead: hello"}
        await service.PlivoWebhookController(db).process(ws, lead_id, payload)
        lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id)})
        assert "qualification_assessment" not in lead and not lead.get("ai_paused")
    asyncio.run(isolated(run))


# ----------------------------------------------------------------------------- routes

def test_settings_routes_need_the_workspace_and_validate_what_is_saved(monkeypatch):
    import httpx
    from fastapi import FastAPI
    from ai_salesperson import router
    from auth import create_access_token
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
        base = f"/workspaces/{ws}/crm/ai-salesperson"
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            assert (await client.get(base)).status_code == 401
            client.headers["Authorization"] = "Bearer " + create_access_token(str(user_id), "owner@example.test")
            assert (await client.get(f"/workspaces/{foreign_ws}/crm/ai-salesperson")).status_code == 403
            monkeypatch.setenv("JWT_SECRET", "synthetic-ai-salesperson-test-secret-only")
            client.headers["Authorization"] = "Bearer " + create_access_token(str(user_id), "owner@example.test")
            overview = (await client.get(base)).json()
            assert overview["enabled"] is False and not overview["criteria_saved"] and overview["playbook"]["scenarios"][0]["stage"] == "new"
            assert (await client.put(base + "/enabled", json={"enabled": True})).json() == {"enabled": True}
            bad = await client.put(base + "/criteria", json={**TEMPLATE, "thresholds": {"qualified": 40, "more_info": 60}})
            assert bad.status_code == 422
            assert (await client.put(base + "/criteria", json=TEMPLATE)).status_code == 200
            scenarios = overview["playbook"]["scenarios"]
            scenarios[0]["title"] = "Qualify and book a visit"
            saved = (await client.put(base + "/playbook", json={"scenarios": scenarios})).json()["playbook"]
            assert saved["scenarios"][0]["title"] == "Qualify and book a visit"
            nowhere = await client.put(base + "/playbook", json={"scenarios": [{**scenarios[0], "stage": "mars"}]})
            assert nowhere.status_code == 422
            assert (await client.put(f"{base}/leads/{lead_id}/paused", json={"paused": True})).json() == {"paused": True}
            workspace = await db.workspaces.find_one({"_id": ObjectId(ws)})
            assert workspace["ai_salesperson"]["enabled"] and workspace["qualification_criteria"]["criteria"][0]["key"] == "need"
            assert (await db.crm_leads.find_one({"_id": ObjectId(lead_id)}))["ai_paused"] is True
    asyncio.run(isolated(run))
