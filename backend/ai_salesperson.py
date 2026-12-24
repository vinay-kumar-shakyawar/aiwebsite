"""The AI salesperson: pausing AI calls on a lead.

Routes (under /workspaces/{ws_id}/crm/ai-salesperson):
- PUT    /leads/{lead_id}/paused   a person takes a lead over (automatic AI calls stop) or hands it back

Callbacks, lead memory and the unreached stage live in ``callbacks``, ``lead_memory``, ``plivo_calls`` and
``qualification_service``.
"""
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from crm import db_from, require_workspace_access
from models import now_iso

router = APIRouter(prefix="/workspaces/{ws_id}/crm/ai-salesperson", tags=["ai-salesperson"])


class PausedBody(BaseModel):
    paused: bool


@router.put("/leads/{lead_id}/paused")
async def set_lead_paused(ws_id: str, lead_id: str, request: Request, body: PausedBody):
    """A person takes a lead over (AI calls stop) or hands it back to the AI salesperson."""
    await require_workspace_access(request, ws_id)
    if not ObjectId.is_valid(ws_id):
        raise HTTPException(422, "Invalid workspace")
    if not ObjectId.is_valid(lead_id):
        raise HTTPException(422, "Invalid lead")
    db = db_from(request)
    change = ({"$set": {"ai_paused": True, "ai_paused_reason": "Paused by a person", "ai_paused_at": now_iso()}} if body.paused
              else {"$set": {"ai_paused": False}, "$unset": {"ai_paused_reason": "", "ai_paused_at": ""}})
    done = await db.crm_leads.update_one({"_id": ObjectId(lead_id), "workspace_id": ws_id}, change)
    if not done.matched_count:
        raise HTTPException(404, "Lead not found")
    return {"paused": body.paused}
