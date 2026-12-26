"""memory_v2 calls: lead name, phone, the lead's whole memory and this call's instructions."""
import asyncio

import pytest
from bson import ObjectId
from cryptography.fernet import Fernet

import voice_inputs
from tests.fake_mongo import FakeDb
from voice_config import safe_config
from voice_providers import SarvamVoiceProvider


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("VOICE_CREDENTIAL_KEYS", Fernet.generate_key().decode())
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://crm.example")


CFG = {"organization_id": "org", "workspace_id": "sws", "app_id": "app", "app_version": 3, "connection_id": "connection",
       "agent_phone_number": "+14155550123", "credentials": {"api_key": "private", "callback_token": "callback-private"}}
BASE = {"workspace_id": "ws", "lead_id": "lead", "customer_name": "Asha", "lead_name": "Asha", "lead_phone": "+14155550124",
        "to_number": "+14155550124", "lead_context": "Requirement: website design", "lead_memory": "LEAD MEMORY ...", "instructions": "Call about the proposal"}


def test_instructions_order():
    agent = {"name": "Ping", "role": "follow_up", "instructions": "Be warm"}
    text = voice_inputs.call_instructions(agent, {"text": "Follow up on the proposal. Second try", "purpose": "proposal_follow_up"}, "Second try")
    assert text.startswith("This call is placed by Ping (Follow-up agent).")
    assert text.index("Follow up on the proposal") < text.index("Automation step: Second try") < text.index("Be warm")
    assert text.count("Second try") == 1   # the step's text is not repeated inside the purpose


def test_instructions_first_call_questions():
    agent = {"name": "Qualification agent", "role": "first_call"}
    first = voice_inputs.call_instructions(agent, {"text": "", "first_call": True}, questions=["Budget?"])
    later = voice_inputs.call_instructions(agent, {"text": "They asked for a callback", "first_call": False}, questions=["Budget?"])
    assert "Budget?" in first and "Budget?" not in later


def test_instructions_business_block_and_limit():
    agent = {"name": "Ping", "role": "follow_up", "instructions": "y" * 5000}
    text = voice_inputs.call_instructions(agent, {"text": "Call them"}, business="BUSINESS: Acme", limit=3000)
    assert text.startswith("BUSINESS: Acme") and len(text) <= 3000 and "Call them" in text


def test_build_payload_memory_v2():
    provider = SarvamVoiceProvider()
    variables = provider.build_payload(BASE, {**CFG, "payload_mode": "memory_v2"}, "session")["app_config"]["agent_variables"]
    assert set(variables) == {"lead_name", "lead_phone", "lead_memory", "instructions", "lead_context"}
    assert variables["lead_context"] == voice_inputs.OUTBOUND_MARKER
    assert variables["lead_memory"] == "LEAD MEMORY ..." and variables["instructions"] == "Call about the proposal"
    opened = provider.build_payload(BASE, {**CFG, "payload_mode": "memory_v2", "opening_line_ready": True}, "session")["app_config"]["agent_variables"]
    assert opened["opening_line"] == "Hi, am I speaking with Asha?"


def test_build_payload_old_modes_unchanged():
    variables = SarvamVoiceProvider().build_payload(BASE, {**CFG, "payload_mode": "lead_context_v1"}, "session")["app_config"]["agent_variables"]
    assert variables == {"lead_name": "Asha", "lead_phone": "+14155550124", "lead_context": "Requirement: website design"}


def test_config_accepts_memory_v2():
    assert safe_config("sarvam", {"payload_mode": "memory_v2"}) == {"payload_mode": "memory_v2"}


def test_memory_inputs_records_lead_memory_agent():
    db, ws_id = FakeDb(), str(ObjectId())
    agent = {"_id": ObjectId(), "workspace_id": ws_id, "name": "Ping", "role": "follow_up", "instructions": "Be warm"}
    db.ai_agents.docs.append(agent)
    lead = {"_id": ObjectId(), "status": "proposal", "field_values": {"full_name": "Vinay"}, "created_at": "2026-12-20T05:00:00+00:00"}
    crew = {"agent_id": str(agent["_id"]), "agent_name": "Ping", "agent_role": "follow_up"}
    inputs = asyncio.run(voice_inputs.memory_inputs(db, ws_id, lead, crew, {"text": "Follow up"}, [], "Second try", {"states": []}, {}, session_id="s1"))
    assert inputs["lead_memory"].startswith("LEAD MEMORY") and inputs["instructions"].startswith("This call is placed by Ping")
    assert "Automation step: Second try" in inputs["instructions"]
    row = db.crew_activity.docs[0]
    assert row["agent_role"] == "lead_memory" and row["kind"] == "memory_prepared" and "Vinay" in row["text"] and row["ref"] == "s1"


def test_long_business_block_never_pushes_out_the_purpose():
    agent = {"name": "Ping", "role": "follow_up", "instructions": "Be brief."}
    text = voice_inputs.call_instructions(agent, {"text": "Send the proposal", "first_call": False}, "Ask about the proposal",
                                          business="B" * 6000, limit=4500)
    assert len(text) <= 4500
    assert "This call is placed by Ping" in text and "Automation step: Ask about the proposal" in text
    assert "Send the proposal" in text and "Be brief." in text


def test_only_the_master_agent_gets_a_business_block():
    profile = {"agent_name": "Asha", "business_name": "Acme", "behaviour": "FIRST CALL SCRIPT: ask budget, timeline"}
    workspace = {"name": "Acme"}
    assert voice_inputs.master_business({"voice_agent_type": "dedicated"}, profile, workspace) == ""
    assert voice_inputs.master_business({}, profile, workspace) == ""
    block = voice_inputs.master_business({"voice_agent_type": "master"}, profile, workspace)
    assert block.startswith("YOU ARE Asha, CALLING FOR Acme.")
    assert "FIRST CALL SCRIPT" not in block and "meeting" not in block.lower()
