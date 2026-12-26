"""Moving a Sarvam agent to the new call format (memory_v2). A fake MCP client only: no Sarvam, no Mongo."""
import asyncio

import pytest
from bson import ObjectId
from fastapi import HTTPException

import managed_voice
import sarvam_agent_builder as builder
import voice_api
from tests.fake_mongo import FakeDb

OUTPUTS = [item["name"] for item in voice_api.SARVAM_QUALIFICATION_OUTPUTS]


def run(coro):
    return asyncio.run(coro)


class FakeMcp:
    calls = []
    fail_edits = False

    def __init__(self, db, ws_id, connection):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def tool(self, name, arguments):
        FakeMcp.calls.append((name, arguments))
        if name == "configure_agent" and "prompt_edits" in arguments and FakeMcp.fail_edits:
            raise builder.SarvamBuilderError(422, "edit_failed", "old text not found")
        if name == "agents" and arguments.get("operation") == "get":
            include = (arguments.get("params") or {}).get("include") or []
            if "versions" in include:
                return {"versions": [{"app_version": 4, "status": "committed"}, {"app_version": 5, "status": "committed"}]}
            return {"variables": {item["name"]: {"update_post_interaction": False} for item in voice_api.MEMORY_INPUTS},
                    "prompt_text": {"states": {"main": {"instructions": "uses lead_memory and instructions"}}}}
        return {}


@pytest.fixture
def world(monkeypatch):
    FakeMcp.calls, FakeMcp.fail_edits = [], False
    monkeypatch.setattr(builder, "SarvamMcpClient", FakeMcp)

    async def synced(db, ws_id):
        return None
    import sarvam_inbound
    monkeypatch.setattr(sarvam_inbound, "sync_after_agent_change", synced)
    db, ws_id = FakeDb(), str(ObjectId())
    db.workspaces.docs.append({"_id": ObjectId(ws_id), "name": "Acme"})
    db.workspace_voice_provider_configs.docs.append({"workspace_id": ws_id, "provider": "sarvam", "revision": 1,
                                                     "config": {"app_id": "App-1", "app_version": 4, "payload_mode": "lead_context_v1"}})
    db.sarvam_account_connections.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "status": "connected"})
    return db, ws_id


def saved_config(db):
    return db.workspace_voice_provider_configs.docs[0]["config"]


def test_upgrade_calls_mcp_in_order(world):
    db, ws_id = world
    out = run(builder.upgrade_agent(db, ws_id))
    names = [(name, arguments.get("operation")) for name, arguments in FakeMcp.calls]
    assert names[:2] == [("configure_agent", None), ("configure_agent", None)]
    variables = FakeMcp.calls[0][1]["config"]["llm_config"]["agent_config"]["agent_variables"]
    assert variables["lead_memory"]["update_post_interaction"] is False and variables["instructions"]["needs_initial_value"] is True
    assert all(variables[name] is None for name in OUTPUTS)
    edits = FakeMcp.calls[1][1]["prompt_edits"]
    assert [(edit["old_text"], edit["new_text"]) for edit in edits] == [tuple(pair) for pair in voice_api.MEMORY_PROMPT_EDITS]
    assert ("agents", "get") in names and ("agents", "commit") in names
    assert names.index(("agents", "commit")) > names.index(("configure_agent", None))
    assert out == {"current": 5, "payload_mode": "memory_v2"}
    assert saved_config(db)["payload_mode"] == "memory_v2" and saved_config(db)["app_version"] == 5


def test_upgrade_falls_back_to_append_when_edit_fails(world):
    db, ws_id = world
    FakeMcp.fail_edits = True
    run(builder.upgrade_agent(db, ws_id))
    appended = [arguments for name, arguments in FakeMcp.calls if name == "configure_agent" and "prompt_append" in arguments]
    assert appended and "lead_memory" in appended[0]["prompt_append"] and appended[0]["prompt_scope"] == "state"


def test_upgrade_needs_sign_in(world):
    db, ws_id = world
    db.sarvam_account_connections.docs.clear()
    with pytest.raises(HTTPException) as refused:
        run(builder.upgrade_agent(db, ws_id))
    assert refused.value.status_code == 409 and refused.value.detail["code"] == "sign_in_required"


def test_verify_memory_v2_requires_inputs_not_outputs():
    good = {"variables": {item["name"]: {"update_post_interaction": False} for item in builder.MEMORY_INPUT_VARIABLES},
            "prompt_text": {"states": {"main": {"instructions": "read lead_memory"}}}}
    builder.verify_agent(good, builder.MEMORY_INPUT_VARIABLES, "memory_v2")
    missing = {**good, "variables": {key: value for key, value in good["variables"].items() if key != "lead_memory"}}
    with pytest.raises(HTTPException):
        builder.verify_agent(missing, builder.MEMORY_INPUT_VARIABLES, "memory_v2")


def test_manual_upgraded_switch(world):
    db, ws_id = world
    db.sarvam_account_connections.docs.clear()
    out = run(builder.mark_manual_upgraded(db, ws_id))
    assert out["payload_mode"] == "memory_v2" and saved_config(db)["payload_mode"] == "memory_v2" and FakeMcp.calls == []
    with pytest.raises(HTTPException) as again:
        run(builder.mark_manual_upgraded(db, ws_id))
    assert again.value.status_code == 422


def test_new_agent_created_as_memory_v2():
    config = builder.build_agent_config(builder.AgentCreateRequest(creation_key="key-0001", agent_name="Priya", connection_id="c", agent_phone_number="+14155550123"),
                                        builder.MEMORY_INPUT_VARIABLES, outputs=False)
    variables = config["llm_config"]["agent_config"]["agent_variables"]
    assert set(variables) == {item["name"] for item in builder.MEMORY_INPUT_VARIABLES}
    assert builder.NEW_AGENT_MODE == "memory_v2"


def test_memory_setup_prompt_for_manual_mode():
    text = voice_api.memory_setup_prompt("Acme", "flats", "qualify", "be warm")
    assert "lead_memory" in text and "instructions" in text and "Delete these output variables" in text
    assert all(name in text for name in OUTPUTS) and "Do not fill any output variables" in text


def test_managed_payload_mode_env(monkeypatch):
    monkeypatch.delenv("SARVAM_MASTER_PAYLOAD_MODE", raising=False)
    assert managed_voice.managed_payload_mode() == "managed_v1"
    monkeypatch.setenv("SARVAM_MASTER_PAYLOAD_MODE", "memory_v2")
    assert managed_voice.managed_payload_mode() == "memory_v2"
    monkeypatch.setenv("SARVAM_MASTER_PAYLOAD_MODE", "surprise")
    assert managed_voice.managed_payload_mode() == "managed_v1"


def test_master_agent_memory_v2(monkeypatch):
    FakeMcp.calls = []
    monkeypatch.setattr(builder, "SarvamMcpClient", FakeMcp)

    async def connection(db, ws_id):
        return {"_id": ObjectId()}
    monkeypatch.setattr(builder, "sarvam_connection", connection)
    original = FakeMcp.tool

    async def tool(self, name, arguments):
        if name == "configure_agent" and "name" in arguments:
            FakeMcp.calls.append((name, arguments))
            return {"id": "Master-1"}
        if name == "agents" and arguments.get("operation") == "get" and "prompt_text" in arguments["params"]["include"]:
            FakeMcp.calls.append((name, arguments))
            return {"variables": {item["name"]: {"update_post_interaction": False} for item in builder.MEMORY_INPUT_VARIABLES},
                    "prompt_text": {"states": {"main": {"instructions": managed_voice.master_prompt_v2()}}}}
        return await original(self, name, arguments)
    monkeypatch.setattr(FakeMcp, "tool", tool)
    ids = run(builder.create_master_agent(FakeDb(), "Master", memory=True))
    created = FakeMcp.calls[0][1]["config"]["llm_config"]["agent_config"]["agent_variables"]
    assert set(created) == {item["name"] for item in builder.MEMORY_INPUT_VARIABLES}
    prompt = next(arguments["prompt_append"] for name, arguments in FakeMcp.calls if "prompt_append" in arguments)
    assert "lead_memory" in prompt and ids["SARVAM_APP_ID"] == "Master-1"


def test_versions_report_the_call_format(world):
    db, ws_id = world
    db.sarvam_account_connections.docs.clear()
    assert run(builder.list_versions(db, ws_id))["payload_mode"] == "lead_context_v1"


def test_versions_from_before_the_upgrade_cannot_take_calls(world):
    db, ws_id = world
    result = run(builder.upgrade_agent(db, ws_id))
    config = db.workspace_voice_provider_configs.docs[0]["config"]
    assert config["memory_since_version"] == result["current"] == 5
    with pytest.raises(builder.SarvamBuilderError) as error:
        run(builder.use_version(db, ws_id, 4))
    assert error.value.status_code == 422 and config["app_version"] == 5
    assert run(builder.use_version(db, ws_id, 5))["current"] == 5


def test_manual_upgrade_remembers_the_version_it_started_from(world):
    db, ws_id = world
    run(builder.mark_manual_upgraded(db, ws_id))
    assert db.workspace_voice_provider_configs.docs[0]["config"]["memory_since_version"] == 4
