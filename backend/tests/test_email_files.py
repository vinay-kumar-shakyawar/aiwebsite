"""Email attachments: the file library, real MIME attachments, automation email steps and the crew's email tool."""
import asyncio
import email
from datetime import timedelta
from types import SimpleNamespace

import pytest
from bson import ObjectId
from fastapi import HTTPException

import automations
import connectors
import email_files
from automations import step
from tests.fake_mongo import FakeDb
from tests.test_automations import NOW, World

PDF = b"%PDF-1.4 brochure"


def run(coro):
    return asyncio.run(coro)


def test_only_real_documents_and_images_can_be_attached():
    assert email_files.checked_file("Price list.pdf", PDF) == ("Price list.pdf", "application/pdf")
    assert email_files.checked_file("../../etc/deck.pptx", b"PK\x03\x04")[0] == "etc deck.pptx"   # no path parts reach the lead
    for name, data, status in [("tool.exe", b"MZ", 415), ("fake.pdf", b"MZ not a pdf", 415), ("empty.pdf", b"", 422),
                               ("huge.pdf", b"%PDF-" + b"x" * email_files.MAX_BYTES, 413)]:
        with pytest.raises(HTTPException) as caught:
            email_files.checked_file(name, data)
        assert caught.value.status_code == status


def test_the_email_carries_the_file_itself_next_to_the_html():
    files = [{"name": "Brochure.pdf", "mime": "application/pdf", "data": PDF}, {"name": "Plan.png", "mime": "image/png", "data": b"\x89PNG..."}]
    message = email.message_from_bytes(connectors.build_message("lead@example.com", "Hi", "<p>Hello</p>", "me@acme.test", "Acme", attachments=files).as_bytes())
    assert message.get_content_type() == "multipart/mixed"
    body, pdf, png = message.get_payload()
    assert body.get_content_type() == "multipart/alternative" and [part.get_content_type() for part in body.get_payload()] == ["text/plain", "text/html"]
    assert (pdf.get_filename(), pdf.get_content_type(), pdf.get_payload(decode=True)) == ("Brochure.pdf", "application/pdf", PDF)
    assert (png.get_filename(), png.get_payload(decode=True)) == ("Plan.png", b"\x89PNG...")
    plain = connectors.build_message("lead@example.com", "Hi", "<p>Hello</p>", "me@acme.test")
    assert plain.get_content_type() == "multipart/alternative"   # no files: the email is exactly as before


def test_every_route_passes_the_files_on(monkeypatch):
    sent = []

    async def smtp(transport, to, subject, html, from_name="", reply_to="", attachments=None):
        sent.append(attachments)

    async def no_connector(db, ws_id, kind):
        return None
    monkeypatch.setattr(connectors, "smtp_send", smtp)
    monkeypatch.setattr(connectors, "get_connector", no_connector)
    monkeypatch.setattr(connectors, "platform_smtp", lambda: {"host": "platform", "from_email": "x@y.z"})
    files = [{"name": "a.pdf", "mime": "application/pdf", "data": PDF}]
    run(connectors.send_workspace_email(None, {"_id": "w1", "name": "Acme"}, "lead@example.com", "Hi", "<p/>", attachments=files))
    assert sent == [files]


def test_library_loads_files_in_order_and_refuses_a_removed_one():
    async def scenario():
        db = FakeDb()
        first = await email_files.save_file(db, "w1", "Brochure.pdf", PDF)
        second = await email_files.save_file(db, "w1", "Prices.docx", b"PK\x03\x04")
        other = await email_files.save_file(db, "w2", "Theirs.pdf", PDF)
        loaded = await email_files.load_attachments(db, "w1", [second["id"], first["id"], second["id"]])
        assert [item["name"] for item in loaded] == ["Prices.docx", "Brochure.pdf"] and loaded[1]["data"] == PDF
        with pytest.raises(email_files.MissingFile):
            await email_files.load_attachments(db, "w1", [other["id"]])   # another workspace's file is never sent
        assert [item["name"] for item in await email_files.list_files(db, "w1")] and "data" not in (await email_files.list_files(db, "w1"))[0]
    run(scenario())


def test_steps_keep_attachments_only_on_email():
    ids = [str(ObjectId()) for _ in range(7)]
    steps = automations.clean_steps([{**step("email", 0, "Hi", subject="Hello"), "attachments": ids + ["bad", ids[0]]},
                                     {**step("call", 60, "Call them"), "attachments": ids}], "lead_added")
    assert steps[0]["attachments"] == ids[:5] and steps[1]["attachments"] == []


def test_an_automation_email_goes_out_with_its_files_and_fails_when_one_was_removed(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        import connectors as conn

        async def send(db, ws, to, subject, html, reply_to=None, to_owner=False, sender="auto", attachments=None):
            world.emails.append({"subject": subject, "files": [item["name"] for item in attachments or []]})
            return {"sent": True}
        monkeypatch.setattr(conn, "send_workspace_email", send)
        brochure = await email_files.save_file(world.db, world.ws_id, "Brochure.pdf", PDF)
        gone = await email_files.save_file(world.db, world.ws_id, "Old.pdf", PDF)
        await world.automation([{**step("email", 0, "Here is our brochure", subject="Brochure"), "attachments": [brochure["id"]]},
                                {**step("email", 60, "And the old one", subject="Old"), "attachments": [gone["id"]]}])
        await world.lead(created=NOW + timedelta(minutes=1))
        await world.tick(NOW + timedelta(minutes=2))
        assert world.emails == [{"subject": "Brochure", "files": ["Brochure.pdf"]}]
        await world.db.email_files.delete_one({"_id": ObjectId(gone["id"])})
        await world.tick(NOW + timedelta(minutes=70))
        failed = world.runs(status="failed")
        assert len(world.emails) == 1 and failed and "removed from your file library" in failed[0]["detail"]   # never sent without its file
    run(scenario())


def test_the_crew_writes_an_email_step_and_attaches_only_library_files(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        tools = SimpleNamespace(db=world.db, workspace=world.ws)
        brochure = await email_files.save_file(world.db, world.ws_id, "Brochure.pdf", PDF)
        doc = await world.automation([step("email", 0, "Hi", subject="Hello", step_id="e1"), step("call", 60, "Call", step_id="c1")], on=False)
        with pytest.raises(ValueError):   # read first
            await automations.run_manager_tool(tools, "update_automation_email", {"automation_id": str(doc["_id"]), "step_id": "e1"})
        listed = await automations.run_manager_tool(tools, "list_automations", {})
        assert listed["files"] == [{"id": brochure["id"], "name": "Brochure.pdf", "size_kb": 0}]
        assert listed["automations"][0]["steps"][0] == {"id": "e1", "step": listed["automations"][0]["steps"][0]["step"], "subject": "Hello", "message": "Hi", "attachments": []}
        with pytest.raises(ValueError):
            await automations.run_manager_tool(tools, "update_automation_email", {"automation_id": str(doc["_id"]), "step_id": "e1", "attachment_ids": [str(ObjectId())]})
        with pytest.raises(ValueError):
            await automations.run_manager_tool(tools, "update_automation_email", {"automation_id": str(doc["_id"]), "step_id": "c1", "subject": "x"})
        saved = await automations.run_manager_tool(tools, "update_automation_email", {"automation_id": str(doc["_id"]), "step_id": "e1",
                                                                                     "subject": "Our brochure", "message": "Attached, {{first_name}}.", "attachment_ids": [brochure["id"]]})
        assert saved["attachments"] == ["Brochure.pdf"] and saved["subject"] == "Our brochure"
        stored = (await world.db.automations.find_one({"_id": doc["_id"]}))["steps"][0]
        assert stored["attachments"] == [brochure["id"]] and stored["message"] == "Attached, {{first_name}}."
    run(scenario())


def test_a_document_taught_to_an_agent_can_be_attached_once(monkeypatch):
    async def scenario():
        import agent_knowledge
        db = FakeDb()
        first = await agent_knowledge.keep_for_email(db, "w1", "a1", "Brochure.pdf", PDF)
        again = await agent_knowledge.keep_for_email(db, "w1", "a1", "Brochure.pdf", PDF)
        notes = await agent_knowledge.keep_for_email(db, "w1", "a1", "notes.txt", b"plain")
        assert first == again and first["name"] == "Brochure.pdf" and notes is None and len(db.email_files.docs) == 1
    run(scenario())
