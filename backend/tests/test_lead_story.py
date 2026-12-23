"""AI Insights starts with what happened: calls counted from the records, each conversation in a line or two."""
import asyncio

from bson import ObjectId

import lead_story
from tests.fake_mongo import FakeDb

TALK = "Agent: Hello, calling about your enquiry. Lead: Yes, I need a new website, budget is tight, call me next week."


def call(status, outcome=None, duration=0, transcript="", at="2026-12-20T10:00:00+00:00", **extra):
    return {"_id": ObjectId(), "workspace_id": "w1", "lead_id": "l1", "status": status, "duration": duration, "transcript": transcript,
            "engine_result": {"call_outcome": outcome} if outcome else {}, "created_at": at, "started_at": at, **extra}


def test_headline_counts_missed_calls_and_conversations():
    assert lead_story.headline([]) == "No calls yet."
    missed = [lead_story.call_result(call("no_answer")), lead_story.call_result(call("busy", "BUSY")),
              lead_story.call_result(call("completed", "CONNECTED", 4, "Agent: Hello?")), lead_story.call_result(call("failed"))]
    assert lead_story.headline(missed) == "Called 4 times, no conversation yet: 1 not answered, 1 busy, 1 picked up, no conversation, 1 failed."
    talked = missed + [lead_story.call_result(call("completed", "CONNECTED", 95, TALK))]
    assert lead_story.headline(talked) == "Spoke once, after 4 calls that did not connect."
    assert lead_story.headline([lead_story.call_result(call("started"))]) == "The first call is in progress."


def run_story(db, monkeypatch, reply):
    calls = []

    async def generate_json(model_id, system, prompt, **kwargs):
        calls.append(prompt)
        if isinstance(reply, Exception):
            raise reply
        return reply

    import llm_service
    monkeypatch.setattr(llm_service, "generate_json", generate_json)
    lead = {"_id": "l1", "lead_notes": [{"summary": "Email sent: Following up", "created_at": "2026-12-21T09:00:00+00:00"}, {"summary": "Note"}]}
    return asyncio.run(lead_story.lead_story(db, {"_id": "w1", "model_id": "m"}, lead)), calls


def test_a_conversation_is_summarised_once_and_kept(monkeypatch):
    db = FakeDb()
    talk = call("completed", "CONNECTED", 95, TALK, at="2026-12-21T10:00:00+00:00")
    asyncio.run(db.plivo_call_sessions.insert_one(call("no_answer")))
    asyncio.run(db.plivo_call_sessions.insert_one(talk))
    story, calls = run_story(db, monkeypatch, {"summary": "Needs a new website on a tight budget; asked to be called next week."})
    assert story["headline"] == "Spoke once, after 1 call that did not connect."
    assert story["conversations"] == [{"at": "2026-12-21T10:00:00+00:00", "duration": "1 min 35 s",
                                       "summary": "Needs a new website on a tight budget; asked to be called next week."}]
    assert story["emails"] == {"count": 1, "last_subject": "Following up", "last_at": "2026-12-21T09:00:00+00:00"}
    again, more = run_story(db, monkeypatch, {"summary": "different"})
    assert again["conversations"][0]["summary"].startswith("Needs a new website") and more == []   # kept, never rewritten


def test_without_the_ai_the_summary_is_empty_not_invented(monkeypatch):
    db = FakeDb()
    asyncio.run(db.plivo_call_sessions.insert_one(call("completed", "CONNECTED", 95, TALK)))
    story, _ = run_story(db, monkeypatch, RuntimeError("model down"))
    assert story["conversations"][0]["summary"] is None
    _, calls = run_story(db, monkeypatch, {"summary": "x"})
    assert calls == []          # not retried on every page view; tried again after an hour
