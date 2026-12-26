"""Call inputs for memory_v2 voice agents: lead_name, lead_phone, lead_memory and instructions.

The agent in the provider keeps only what never changes (its name, voice, the business and its rules). Everything that
changes from call to call travels with the call: the lead's whole story (``lead_memory``, built by the Lead Memory
agent) and what this call is for (``instructions``: which crew agent places it, why, the automation step, that
agent's own instructions and, on a first conversation, the owner's questions).
"""
from managed_voice import brief_text, is_first_call, meeting_rule, questions_text

MEMORY_MODE = "memory_v2"
# memory_v2 agents keep the lead_context input for calls the lead makes to the business; outbound calls fill it with this.
OUTBOUND_MARKER = "OUTBOUND CALL. Use lead_memory and instructions."
INSTRUCTIONS_LIMIT, MANAGED_INSTRUCTIONS_LIMIT = 3000, 4500


def role_title(agent):
    from ai_agents import ROLE_TITLES
    return ROLE_TITLES.get((agent or {}).get("role") or "custom", "Custom agent")


def call_instructions(agent, call_brief, step_text="", questions=(), business="", limit=INSTRUCTIONS_LIMIT, meetings=True):
    """What this one call is for, in the order the agent should weigh it. Never longer than ``limit``."""
    agent = agent or {}
    step_text = " ".join(str(step_text or "").split())
    purpose = brief_text(call_brief)
    if step_text and step_text in " ".join(purpose.split()):
        purpose = " ".join(purpose.split()).replace(step_text, " ").strip(" .") or ""
    name = agent.get("name") or ((call_brief or {}).get("agent_name") if isinstance(call_brief, dict) else "")
    head = []
    head.append(f"This call is placed by {name or 'the AI crew'} ({role_title(agent)}).")
    if purpose:
        head.append(("THIS CALL: " if is_first_call(call_brief) else "THIS CALL (not a first qualification call): ") + purpose)
    if step_text:
        head.append(f"Automation step: {step_text}")
    tail = []
    asked = questions_text(questions) if is_first_call(call_brief) and questions else ""
    if asked:
        tail.append(f"Questions the business wants answered on this call (skip any lead_memory already answers):\n{asked}")
    tail.append(meeting_rule(meetings))
    own = str(agent.get("instructions") or "").strip()
    if own and own in purpose:
        own = ""
    # What this call is for always fits; the business block and the agent's own instructions share what is left.
    business = business.strip() if business else ""
    fixed = "\n\n".join([*head, *tail])
    spare = limit - len(fixed)
    own_part = f"YOUR OWN INSTRUCTIONS\n{own}" if own else ""
    if business:
        business = business[:max(0, spare - (min(len(own_part), 800) + 50 if own_part else 0) - 4)].rstrip()
    parts = [business] if business else []
    room = limit - len("\n\n".join([*parts, *head, *tail])) - len("\n\nYOUR OWN INSTRUCTIONS\n") - 2
    if own and room > 40:
        parts += [*head, f"YOUR OWN INSTRUCTIONS\n{own[:room]}", *tail]
    else:
        parts += [*head, *tail]
    return "\n\n".join(parts)[:limit]


def master_business(agent_config, profile, workspace):
    """Who the shared master agent is and the business it calls for. Only the master needs it: a workspace's own Sarvam
    agent already holds its business. No calling script and no meeting rule here: the call's instructions carry those."""
    from managed_voice import MASTER, business_text, call_variables
    if (agent_config or {}).get("voice_agent_type") != MASTER:
        return ""
    from business_facts import business_facts
    values = call_variables(profile or {}, None, None, workspace)
    details = business_text(profile or {}, business_facts(workspace, limit=1500) if workspace else "")[:1500]
    return f"YOU ARE {values['agent_name'] or 'the assistant'}, CALLING FOR {values['business_name']}.\nBUSINESS DETAILS\n{details}"


async def memory_inputs(db, ws_id, lead, crew, call_brief, questions, step_instruction, settings, workflow, business="",
                        limit=INSTRUCTIONS_LIMIT, meetings=True, session_id=""):
    """lead_memory and instructions for one call, and the Lead Memory agent's row in the crew activity."""
    from bson import ObjectId

    from crew_activity import agent_by_role, lead_label, record
    from lead_memory import build_journey, journey_text
    from callbacks import zone_of
    try:
        journey = await build_journey(db, ws_id, lead, (settings or {}).get("states") or [], zone_of(workflow))
        memory = journey_text(journey)
    except Exception:
        import logging
        logging.getLogger(__name__).exception("Lead memory could not be built for lead %s", (lead or {}).get("_id"))
        journey, memory = {}, ""
    agent = None
    agent_id = str((crew or {}).get("agent_id") or "")
    if ObjectId.is_valid(agent_id):
        agent = await db.ai_agents.find_one({"_id": ObjectId(agent_id), "workspace_id": ws_id})
    agent = agent or {"name": (crew or {}).get("agent_name") or "", "role": (crew or {}).get("agent_role") or "custom"}
    instructions = call_instructions(agent, call_brief, step_instruction, questions, business, limit, meetings)
    calls, notes = len(journey.get("calls") or []), len(journey.get("notes") or [])
    await record(db, ws_id, await agent_by_role(db, ws_id, "lead_memory"), lead, "memory_prepared",
                 f"Prepared {lead_label(lead)}'s memory for the call ({calls} call{'s' if calls != 1 else ''}, {notes} note{'s' if notes != 1 else ''})", session_id)
    return {"lead_memory": memory, "instructions": instructions, "calls": calls, "notes": notes}
