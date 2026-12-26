"""Mark leads already qualified the old way, so a later call can't overwrite their Qualification section.

python migrate_qualified_once.py            # dry run: counts what would change, writes nothing
python migrate_qualified_once.py --apply    # writes qualified_once_at
"""
import argparse
import asyncio
import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

from qualification_service import has_facts


def qualified_before(lead):
    answers = (lead.get("communication_summary") or {}).get("answers")
    return bool(isinstance(answers, dict) and any(str(value or "").strip() for value in answers.values())) or has_facts(lead.get("qualification_data") or {})


async def backfill(db, apply=False):
    """Count (and with apply, mark) leads that hold Qualification answers but no qualified_once_at."""
    query = {"qualified_once_at": {"$exists": False}, "$or": [{"qualification_data": {"$exists": True}}, {"communication_summary.answers": {"$exists": True}}]}
    matched = updated = 0
    async for lead in db.crm_leads.find(query, {"qualification_data": 1, "communication_summary.answers": 1, "last_call_at": 1, "updated_at": 1}):
        if not qualified_before(lead):
            continue
        matched += 1
        if apply:
            moment = lead.get("last_call_at") or lead.get("updated_at") or datetime.now(timezone.utc).isoformat()
            await db.crm_leads.update_one({"_id": lead["_id"], "qualified_once_at": {"$exists": False}}, {"$set": {"qualified_once_at": moment}})
            updated += 1
    return {"matched": matched, "updated": updated}


async def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the marker (without it nothing is written)")
    args = parser.parse_args()
    load_dotenv(Path(__file__).with_name(".env"))
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    try:
        counts = await backfill(client[os.environ["DB_NAME"]], apply=args.apply)
        verb = "Marked" if args.apply else "Would mark"
        print(f"{verb} {counts['matched'] if not args.apply else counts['updated']} already-qualified leads.")
    finally:
        client.close()


if __name__ == "__main__":
    asyncio.run(main())
