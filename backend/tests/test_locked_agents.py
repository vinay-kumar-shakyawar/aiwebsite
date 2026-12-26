"""The Qualification agent and the Lead Memory agent are built in and locked: only their on/off switch changes."""
import asyncio

import pytest
from bson import ObjectId
from fastapi import HTTPException

import ai_agents
from tests.test_ai_ops import FakeDb


def run(coro):
    return asyncio.run(coro)


def test_seed_has_locked_qualification_and_lead_memory():
    db, ws_id = FakeDb(), str(ObjectId())
    docs = run(ai_agents.ensure_agents(db, ws_id))
    by_role = {doc["role"]: doc for doc in docs}
    qualification, memory = by_role["first_call"], by_role["lead_memory"]
    assert qualification["name"] == "Qualification agent" and qualification["locked"] is True and qualification["character"] == "rova"
    assert memory["name"] == "Lead Memory agent" and memory["locked"] is True
    assert memory["actions"] == [] and memory["categories"] == []
    assert not by_role["follow_up"].get("locked")


def test_existing_rova_migrates_and_keeps_switch():
    db, ws_id = FakeDb(), str(ObjectId())
    run(ai_agents.ensure_agents(db, ws_id))
    from ai_ops import stable_id
    rova_id = stable_id("ai_agent", ws_id, "first_call")
    # An older workspace: Rova renamed by the owner, with its own instructions, switched off, never locked.
    run(db.ai_agents.update_one({"_id": rova_id}, {"$set": {"name": "Rova", "instructions": "Be brief", "enabled": False}, "$unset": {"locked": ""}}))
    docs = run(ai_agents.ensure_agents(db, ws_id))
    rova = next(doc for doc in docs if doc["role"] == "first_call")
    assert rova["locked"] is True and rova["name"] == "Qualification agent"
    assert rova["instructions"] == "" and rova["previous_instructions"] == "Be brief"
    assert rova["enabled"] is False


def test_patch_locked_only_enabled():
    assert ai_agents.refuse_locked({"locked": True}, {"enabled": False}) is None
    with pytest.raises(HTTPException) as refused:
        ai_agents.refuse_locked({"locked": True}, {"instructions": "x"})
    assert refused.value.status_code == 409 and refused.value.detail == ai_agents.LOCKED_MESSAGE
    with pytest.raises(HTTPException):
        ai_agents.refuse_locked({"locked": True})
    assert ai_agents.refuse_locked({"locked": False}, {"instructions": "x"}) is None


def test_chat_configure_refused_for_locked():
    from agent_chat import AgentTools
    tools = AgentTools.__new__(AgentTools)
    tools.agent, tools.db, tools.ws_id = {"_id": ObjectId(), "locked": True, "builtin": True}, FakeDb(), str(ObjectId())
    with pytest.raises(ValueError) as refused:
        run(tools.configure({"instructions": "Change yourself"}))
    assert str(refused.value) == ai_agents.LOCKED_MESSAGE


def test_lead_memory_registry_is_read_only():
    from agent_chat import build_registry
    registry = build_registry({"role": "lead_memory", "locked": True, "name": "Lead Memory agent"}, "chat")
    assert not [key for key, entry in registry.items() if entry.get("writes")]
    assert "set_instructions" not in registry and "remember" not in registry
    assert "read_lead_memory" in registry


def test_locked_qualification_agent_cannot_ask_the_owner():
    from agent_chat import build_registry
    registry = build_registry({"role": "first_call", "locked": True, "name": "Rova"}, "work")
    assert "ask_owner" not in registry


def test_answering_a_locked_agents_old_question_closes_it():
    import agent_questions
    db = FakeDb()
    ws_id = str(ObjectId())
    agent_id = ObjectId()
    db.ai_agents.docs.append({"_id": agent_id, "workspace_id": ws_id, "role": "first_call", "locked": True, "name": "Rova", "memory": []})
    qid = ObjectId()
    db.agent_questions.docs.append({"_id": qid, "workspace_id": ws_id, "agent_id": str(agent_id), "question": "Which areas do you serve?",
                                    "status": "open"})
    result = run(agent_questions.answer(db, ws_id, str(qid), "Only Pune"))
    assert result["ok"] is True and result["learned"] == ""
    assert db.agent_questions.docs[0]["status"] == "answered"
    assert db.ai_agents.docs[0]["memory"] == []
