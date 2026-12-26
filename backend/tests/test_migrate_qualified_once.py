"""Leads qualified before the qualify-once rule get their marker, so a later call can't overwrite them. Fakes only."""
import asyncio

from bson import ObjectId

import migrate_qualified_once
from tests.fake_mongo import FakeDb


def seed():
    db = FakeDb()
    db.crm_leads.docs.extend([
        {"_id": ObjectId(), "workspace_id": "w", "communication_summary": {"answers": {"budget": "INR 5,000,000"}}, "last_call_at": "2026-12-20T05:00:00+00:00"},
        {"_id": ObjectId(), "workspace_id": "w", "qualification_data": {"requirement": "2BHK"}, "updated_at": "2026-12-21T05:00:00+00:00"},
        {"_id": ObjectId(), "workspace_id": "w", "qualification_data": {}, "communication_summary": {"answers": {}}},
        {"_id": ObjectId(), "workspace_id": "w", "qualification_data": {"requirement": "Villa"}, "qualified_once_at": "2026-12-01T00:00:00+00:00"},
    ])
    return db


def test_dry_run_writes_nothing():
    db = seed()
    before = [dict(doc) for doc in db.crm_leads.docs]
    counts = asyncio.run(migrate_qualified_once.backfill(db))
    assert counts == {"matched": 2, "updated": 0}
    assert db.crm_leads.docs == before


def test_apply_sets_marker():
    db = seed()
    counts = asyncio.run(migrate_qualified_once.backfill(db, apply=True))
    assert counts == {"matched": 2, "updated": 2}
    first, second, empty, already = db.crm_leads.docs
    assert first["qualified_once_at"] == "2026-12-20T05:00:00+00:00" and second["qualified_once_at"] == "2026-12-21T05:00:00+00:00"
    assert "qualified_once_at" not in empty and already["qualified_once_at"] == "2026-12-01T00:00:00+00:00"
