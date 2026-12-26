"""Who did what: one row for each thing a crew agent did ("Qualification agent: qualified Vinay").

Rows live in ``crew_activity`` and appear in the AI crew feed as done work. Recording never raises: a missing row
must never stop a call or its result from being handled.
"""
import logging
from datetime import datetime, timezone

logger = logging.getLogger(__name__)
COLLECTION = "crew_activity"
KINDS = ("memory_prepared", "qualified", "call_result", "call_note")
TEXT_LIMIT = 300


def agent_fields(agent):
    """agent_id / agent_name / agent_role from an agent doc or from a call's crew_agent dict."""
    agent = agent or {}
    if "agent_name" in agent or "agent_id" in agent:
        return {"agent_id": str(agent.get("agent_id") or ""), "agent_name": agent.get("agent_name") or "", "agent_role": agent.get("agent_role") or ""}
    return {"agent_id": str(agent.get("_id") or ""), "agent_name": agent.get("name") or "", "agent_role": agent.get("role") or "custom"}


def lead_label(lead):
    lead = lead or {}
    return str((lead.get("field_values") or {}).get("full_name") or lead.get("full_name") or lead.get("name") or "Lead")[:120]


async def record(db, ws_id, agent, lead, kind, text, ref=""):
    """Keep one row of what an agent did. Never raises."""
    try:
        await db[COLLECTION].insert_one({
            "workspace_id": str(ws_id), **agent_fields(agent),
            "lead_id": str((lead or {}).get("_id") or ""), "lead_name": lead_label(lead) if lead else "",
            "kind": kind, "text": " ".join(str(text or "").split())[:TEXT_LIMIT], "ref": str(ref or ""),
            "at": datetime.now(timezone.utc).isoformat()})
    except Exception:
        logger.exception("Crew activity could not be recorded workspace_id=%s kind=%s", ws_id, kind)


async def agent_by_role(db, ws_id, role):
    """The workspace's built-in agent for a role, as agent fields. Never raises."""
    try:
        doc = await db.ai_agents.find_one({"workspace_id": str(ws_id), "role": role})
        if not doc:
            from ai_agents import ensure_agents
            doc = next((agent for agent in await ensure_agents(db, str(ws_id)) if agent.get("role") == role), None)
        if doc:
            return agent_fields(doc)
    except Exception:
        logger.exception("Agent for role %s could not be loaded", role)
    from ai_agents import ROLE_TITLES
    return {"agent_id": "", "agent_name": ROLE_TITLES.get(role, ""), "agent_role": role}
