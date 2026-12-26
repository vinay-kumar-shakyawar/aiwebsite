"""Who did what: one row per thing a crew agent did, shown in the AI crew feed."""
import asyncio
from datetime import datetime, timezone

from bson import ObjectId

import crew_activity
import crew_feed
from tests.fake_mongo import FakeDb
from tests.test_crew_feed import NOW, world  # noqa: F401


def run(coro):
    return asyncio.run(coro)


def test_record_writes_row():
    db, ws_id = FakeDb(), str(ObjectId())
    agent = {"_id": ObjectId(), "name": "Lead Memory agent", "role": "lead_memory"}
    lead = {"_id": ObjectId(), "field_values": {"full_name": "Vinay"}}
    run(crew_activity.record(db, ws_id, agent, lead, "memory_prepared", "x" * 400, "session-1"))
    row = db.crew_activity.docs[0]
    assert row["workspace_id"] == ws_id and row["agent_id"] == str(agent["_id"]) and row["agent_name"] == "Lead Memory agent"
    assert row["agent_role"] == "lead_memory" and row["lead_id"] == str(lead["_id"]) and row["lead_name"] == "Vinay"
    assert row["kind"] == "memory_prepared" and len(row["text"]) == 300 and row["ref"] == "session-1"
    assert datetime.fromisoformat(row["at"]).tzinfo is not None


def test_record_accepts_crew_agent_dict():
    db, ws_id = FakeDb(), str(ObjectId())
    run(crew_activity.record(db, ws_id, {"agent_id": "a1", "agent_name": "Ping", "agent_role": "follow_up"}, None, "call_result", "No answer"))
    row = db.crew_activity.docs[0]
    assert (row["agent_id"], row["agent_name"], row["agent_role"], row["lead_id"]) == ("a1", "Ping", "follow_up", "")


def test_record_swallows_errors():
    class Broken:
        async def insert_one(self, doc):
            raise RuntimeError("down")

    class Db:
        crew_activity = Broken()

    run(crew_activity.record(Db(), "ws", {"name": "x"}, None, "call_result", "text"))   # no exception


def test_agent_by_role():
    db, ws_id = FakeDb(), str(ObjectId())
    ref = run(crew_activity.agent_by_role(db, ws_id, "lead_memory"))
    assert ref["agent_name"] == "Lead Memory agent" and ref["agent_role"] == "lead_memory" and ref["agent_id"]


def test_feed_includes_activity(world):
    db, ws, ws_id = world
    db.crew_activity.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "agent_id": "a1", "agent_name": "Qualification agent",
                                  "agent_role": "first_call", "lead_id": "l1", "lead_name": "Vinay", "kind": "qualified",
                                  "text": "Qualified Vinay: needs a 2BHK", "ref": "s1", "at": NOW.isoformat()})
    items = run(crew_feed.feed(db, ws_id, ws))["items"]
    row = next(item for item in items if item["source"] == "activity")
    assert row["state"] == "done" and row["title"] == "Qualified Vinay: needs a 2BHK" and row["agent"]["name"] == "Qualification agent"
    assert row["lead_name"] == "Vinay" and row["kind"] == "qualified"
