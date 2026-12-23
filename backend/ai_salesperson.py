"""The AI salesperson settings: scoring criteria, the calling playbook and the on/off switch.

Routes (under /workspaces/{ws_id}/crm/ai-salesperson):
- GET    ""                  everything the settings screens need (enabled, criteria, playbook, stages)
- PUT    /enabled            turn the AI salesperson on or off
- PUT    /criteria           save the scoring criteria
- POST   /criteria/chat      one turn of setting criteria up by chat (nothing saved)
- PUT    /playbook           save the playbook
- POST   /playbook/draft     a playbook drafted from the Business brain and the stages (nothing saved)
- POST   /playbook/chat      the playbook changed as the owner describes (nothing saved)

While it is off, calls work exactly as before (qualification only). When it is on, each call follows the scenario for
the lead's stage (``objective_for``) and is judged against it after the call (``call_assessment``).
"""
import logging

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from crm import db_from, ensure_crm_settings, require_workspace_access
from models import now_iso
from playbook import Playbook, checked, draft, playbook_of, revise
from qualification_criteria import CriteriaConfig, chat as criteria_chat, config_of

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/workspaces/{ws_id}/crm/ai-salesperson", tags=["ai-salesperson"])


def enabled(workspace):
    return bool(((workspace or {}).get("ai_salesperson") or {}).get("enabled"))


async def objective_for(db, ws_id, lead, workspace, callback=False, call_brief=None):
    """(scenario, call brief) for this call when the AI salesperson is on, else (None, call_brief unchanged).

    A callback continues the scenario of the call where the lead asked for it. A reason from the daily plan or a
    callback travels with the scenario's objective. Never raises: a broken playbook falls back to the old call.
    """
    if not enabled(workspace):
        return None, call_brief
    try:
        from managed_voice import brief_text
        from playbook import objective_text, pick
        settings = await ensure_crm_settings(db, ws_id)
        playbook = playbook_of(workspace, settings.get("states") or [])
        earlier = (lead.get("qualification_call") or {}).get("scenario_id") if callback else ""
        scenario = next((item for item in playbook["scenarios"] if item["id"] == earlier), None) if earlier else None
        scenario = scenario or pick(playbook, lead.get("status") or "new", "callback" if callback else "entered")
        if not scenario:
            return None, call_brief
        reason = brief_text(call_brief)
        criteria = config_of(workspace) if scenario.get("assess_criteria") else None
        text = objective_text(scenario, criteria, reason=reason)
        brief = dict(call_brief) if isinstance(call_brief, dict) else {}
        first = bool(scenario.get("assess_criteria")) and not callback and not (lead.get("communication_summary") or {}).get("answers")
        brief.update({"text": text, "purpose": brief.get("purpose") or ("first_call" if first else "follow_up"), "first_call": first,
                      "scenario_id": scenario["id"]})
        return scenario, brief
    except Exception:
        logger.exception("The playbook objective could not be built for lead %s", lead.get("_id"))
        return None, call_brief


async def _workspace(request, ws_id):
    await require_workspace_access(request, ws_id)
    if not ObjectId.is_valid(ws_id):
        raise HTTPException(422, "Invalid workspace")
    db = db_from(request)
    return db, await db.workspaces.find_one({"_id": ObjectId(ws_id)}) or {}


async def _states(db, ws_id):
    return (await ensure_crm_settings(db, ws_id)).get("states") or []


@router.get("")
async def overview(ws_id: str, request: Request):
    db, workspace = await _workspace(request, ws_id)
    states = await _states(db, ws_id)
    stored = workspace.get("playbook") or {}
    return {"enabled": enabled(workspace), "criteria": config_of(workspace), "criteria_saved": bool(workspace.get("qualification_criteria")),
            "playbook": playbook_of(workspace, states), "playbook_saved": bool(stored.get("scenarios")),
            "stages": [{"key": state["key"], "label": state.get("label") or state["key"]} for state in sorted(states, key=lambda s: s.get("order", 0)) if state.get("key")]}


class EnabledBody(BaseModel):
    enabled: bool


@router.put("/enabled")
async def set_enabled(ws_id: str, request: Request, body: EnabledBody):
    db, _ = await _workspace(request, ws_id)
    await db.workspaces.update_one({"_id": ObjectId(ws_id)}, {"$set": {"ai_salesperson.enabled": body.enabled, "ai_salesperson.updated_at": now_iso()}})
    return {"enabled": body.enabled}


@router.put("/criteria")
async def save_criteria(ws_id: str, request: Request, body: CriteriaConfig):
    db, _ = await _workspace(request, ws_id)
    value = {**body.model_dump(), "updated_at": now_iso()}
    await db.workspaces.update_one({"_id": ObjectId(ws_id)}, {"$set": {"qualification_criteria": value}})
    return {"criteria": value}


class ChatBody(BaseModel):
    messages: list[dict] = Field(default_factory=list, max_length=30)
    draft: dict | None = None


@router.post("/criteria/chat")
async def chat_criteria(ws_id: str, request: Request, body: ChatBody):
    db, workspace = await _workspace(request, ws_id)
    if not body.messages:
        raise HTTPException(422, "Describe who a good lead is")
    from ai_usage import usage_scope
    try:
        with usage_scope(ws_id, "qualification_criteria", {}):
            return await criteria_chat(workspace, body.messages, body.draft, workspace.get("model_id"))
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Criteria chat failed error_type=%s", type(exc).__name__)
        raise HTTPException(502, "The AI could not answer just now. Try again.") from None


@router.put("/playbook")
async def save_playbook(ws_id: str, request: Request, body: Playbook):
    db, _ = await _workspace(request, ws_id)
    states = await _states(db, ws_id)
    value = {**checked(body.model_dump(), states), "updated_at": now_iso()}
    if not value["scenarios"]:
        raise HTTPException(422, "Add at least one scenario for one of your stages")
    await db.workspaces.update_one({"_id": ObjectId(ws_id)}, {"$set": {"playbook": value}})
    return {"playbook": value}


@router.post("/playbook/draft")
async def draft_playbook(ws_id: str, request: Request):
    db, workspace = await _workspace(request, ws_id)
    from ai_usage import usage_scope
    with usage_scope(ws_id, "calling_playbook", {}):
        return {"playbook": await draft(workspace, await _states(db, ws_id), workspace.get("model_id"))}


class PausedBody(BaseModel):
    paused: bool


@router.put("/leads/{lead_id}/paused")
async def set_lead_paused(ws_id: str, lead_id: str, request: Request, body: PausedBody):
    """A person takes a lead over (AI calls stop) or hands it back to the AI salesperson."""
    db, _ = await _workspace(request, ws_id)
    if not ObjectId.is_valid(lead_id):
        raise HTTPException(422, "Invalid lead")
    change = ({"$set": {"ai_paused": True, "ai_paused_reason": "Paused by a person", "ai_paused_at": now_iso()}} if body.paused
              else {"$set": {"ai_paused": False}, "$unset": {"ai_paused_reason": "", "ai_paused_at": ""}})
    done = await db.crm_leads.update_one({"_id": ObjectId(lead_id), "workspace_id": ws_id}, change)
    if not done.matched_count:
        raise HTTPException(404, "Lead not found")
    return {"paused": body.paused}


class PlaybookChatBody(BaseModel):
    instruction: str = Field(min_length=1, max_length=2000)
    playbook: dict | None = None


@router.post("/playbook/chat")
async def chat_playbook(ws_id: str, request: Request, body: PlaybookChatBody):
    db, workspace = await _workspace(request, ws_id)
    states = await _states(db, ws_id)
    current = checked(body.playbook, states) if body.playbook else playbook_of(workspace, states)
    from ai_usage import usage_scope
    try:
        with usage_scope(ws_id, "calling_playbook", {}):
            return await revise(current, body.instruction, states, workspace.get("model_id"))
    except Exception as exc:
        logger.warning("Playbook chat failed error_type=%s", type(exc).__name__)
        raise HTTPException(502, "The AI could not make that change just now. Try again or edit it by hand.") from None
