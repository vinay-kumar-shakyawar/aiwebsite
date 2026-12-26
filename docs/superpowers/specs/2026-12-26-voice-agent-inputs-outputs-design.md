# Voice agents: inputs, outputs and the two locked crew agents

Date: 2026-12-26 · Status: draft for approval

## Why

SalesMars is a playground: a pipeline, leads, and players (crew agents) that use connections (Call, Email, Meetings,
Automations) under instructions. Communications come first, and voice agents first among them. Sarvam is the base;
every later voice provider follows the same shape.

Today the Sarvam agent carries too much. Its prompt holds the business, the questions and the qualification rules.
It also writes 12 qualification answers itself. A change made in SalesMars therefore often means editing the agent
in Sarvam and, in manual mode, copying new prompts and bumping the version by hand. The owner wants the agent in
Sarvam to stay fixed (name, voice, core instructions about the business and Brain). Everything that changes from
call to call should travel with the call. SalesMars decides what a call meant, and every action shows who did it.

## Goals

1. Every call sends exactly four inputs: `lead_name`, `lead_phone`, `lead_memory` and `instructions`.
2. Every call returns only facts: transcript, recording link, status, failure reason and duration. The agent judges nothing.
3. SalesMars writes one summary per answered call and does all qualification from the transcript.
4. Two new locked crew agents own this work:
   - the **Qualification agent**, which is today's Rova, renamed and locked;
   - the **Lead Memory agent**, which is new.
5. Every voice action is shown in the AI crew as "<agent>: <what it did>".

## Non-goals

- New voice providers. The shape is built so they can follow it, but only Sarvam is changed now.
- Changing how either Sarvam connection works. The settings card keeps both the MCP sign-in and the API-key
  (manual) setup, and nothing in those flows is removed.
- Email, meetings and automations beyond the call step's instructions.
- Re-qualifying a lead after its first qualification.

## Anti-goals (a failure even if it works)

- The Qualification section changes after a later call, for example a follow-up call at the Proposal stage. It is
  filled in once, and later calls only add notes.
- A call goes out with an empty or wrong `instructions` input, so a follow-up call runs the first-call script.
- An owner on manual mode has their calls silently break, or start sending variables their Sarvam agent does not know.
- The Qualification agent or Lead Memory agent can be edited, renamed, switched off or deleted.
- A summary or qualification states something the transcript doesn't say.

## Decisions made with the owner

| Topic | Decision |
|---|---|
| Inputs | lead name, phone, lead memory and instructions |
| Lead memory | the whole journey, newest first: entered the pipeline (when, source), requirement, stage changes, every call attempt with result, all transcripts, notes |
| Instructions | the crew agent placing the call (its label and instructions) plus, when an automation places it, that step's instruction text |
| Fixed in the Sarvam agent | name, voice, core instructions about the organisation and Brain |
| Outputs | transcript, one summary of the call (written by SalesMars), recording link, call status, failure reason |
| Qualification | done by SalesMars from the transcript, only once, after the first answered qualification call |
| Later calls | update the lead's notes, never the Qualification answers; they still act on DND, "not interested" (stage to lost) and callbacks/retries |
| Approach | A: Rova becomes the locked Qualification agent; a new locked Lead Memory agent |

## Approaches considered

- **A. Rova becomes the locked Qualification agent, and a new locked Lead Memory agent is added (chosen).** Rova
  already works only New leads and places the first call, so ownership stays in one place. Cost: owners who edited
  Rova's instructions have them replaced by the locked version.
- **B. Keep Rova and add two new locked agents.** No existing agent changes, but two agents appear to own new leads,
  which breaks "who did what".
- **C. No new agents; memory and qualification run in the background with only a log.** Least work, but the owner
  can't ask them questions ("tell me about this lead"), which they explicitly want.

## How it works today (what this touches)

- **Call start.** `plivo_calls.start_qualification_call` (around line 2380) assembles the payload. For Sarvam agents
  in `payload_mode` `lead_context_v1` or `managed_v1`, it builds `lead_context` from:
  - `lead_context.prepare_lead_context` (an LLM briefing, capped at 4500 characters);
  - `lead_memory.lead_memory_text` (stage, answers, last 3 calls, 4 notes, objections);
  - `managed_voice.context_with_brief` (the call brief and first-call questions).
  It then sends `lead_name`, `lead_phone` and `lead_context`. `managed_v1` also sends `voice_agent_variables`.
- **Call brief.** A call brief already exists (`lead_plans.call_brief_for`). It carries the purpose and the agent's name.
- **Call result.** The webhook `/api/sarvam/workspaces/{ws}/calls/{session}/result` (`SarvamCallback`) carries:
  - status, duration, failure_reason;
  - `interaction_transcript`;
  - `final_agent_variables`, which holds the 12 `SARVAM_QUALIFICATION_OUTPUTS` in `voice_api.py`.
  The recording is fetched separately. `qualification_service.extract_facts` already extracts facts from the
  transcript with an LLM, using evidence only.
- **Summaries.** `lead_story.summarise` already writes a 1–2 sentence summary per answered call from its transcript
  and keeps it on the call session.
- **Activity.** `crew_feed.py` already builds the crew's done/running/upcoming feed. Its rows carry `agent_id`,
  `agent_name` and `agent_role`.
- **Built-in agents.** `ai_agents.ROLES` holds `first_call` (Rova, "Calling agent", categories `["new"]`),
  `follow_up` and `proposal`. Stored agents are marked `builtin: True`.
- **Sarvam agent prompts.**
  - MCP-built agents: `sarvam_agent_builder.create_agent` writes `sarvam_runtime_prompt`, and `republish_agent`
    edits only `owner_section`.
  - Manual mode: the owner copies `sarvam_setup_prompt` and `sarvam_output_setup_prompt` from `voice_api.py`.
- **Automation call steps.** These carry an instruction text (for example "Second try: they did not answer…") and
  place the call through `start_qualification_call` (`automations.do_call`).

## Design

### 1. Call inputs (new `payload_mode`: `memory_v2`)

| Variable | Content | Limit |
|---|---|---|
| `lead_name` | as today | — |
| `lead_phone` | as today | — |
| `lead_memory` | built by the Lead Memory agent (§3), newest first, plain text, treated by the agent as reference data | 12 000 characters; older items are cut first, never the newest call |
| `instructions` | see below | 3 000 characters |

`instructions` is assembled by SalesMars, in this order:
1. `This call is placed by <agent name> (<role title>).`
2. The purpose and steps from the existing call brief (`call_brief_for`).
3. When an automation placed the call, a line `Automation step: <step instruction>`.
4. The placing agent's own instructions (its playbook).
5. On the qualification call only, the owner's first-call questions, minus those the lead memory already answers.
   This is the same rule as today.

The pieces SalesMars already assembles stay as they are. What changes is that they go into `instructions` instead
of being mixed into `lead_context`. For `memory_v2` agents the LLM briefing (`prepare_lead_context`) is no longer
called; the memory is sent as built.

Agents on `lead_context_v1` or `managed_v1` keep receiving today's payload until they are upgraded (§5). A call never
sends variables the agent wasn't set up for.

### 2. Call outputs

- The `memory_v2` Sarvam prompt no longer defines the 12 output variables.
- On the result webhook SalesMars stores, on the call session:
  - `transcript`, `status`, `failure_reason` and `duration`;
  - `recording_url`, fetched as today;
  - `summary`, written once by `lead_story.summarise`, the existing function.
- Whatever the agent puts in `final_agent_variables` is ignored for `memory_v2` agents.
- For older agents (`lead_context_v1`, `managed_v1`), today's handling of `final_agent_variables` is kept unchanged.

### 3. Lead Memory agent (new, locked)

- **Its record.** A new built-in role, `lead_memory`, in `ai_agents.SPECIALISTS`:
  - no actions and no categories;
  - name "Lead Memory agent", with a character face from the existing set or `pulse`;
  - `locked: True`.
- **What it does: builds memory.** It owns `lead_memory` building. The builder extends `lead_memory.build_memory`
  to cover the whole journey, newest first:
  - created at and source;
  - the requirement (the Qualification section, once filled);
  - stage changes with dates;
  - every call attempt with its result, plus the summary and full transcript for answered calls;
  - all notes;
  - emails sent (subject and date).
  The current caps (`MAX_CALLS=3`, `MAX_NOTES=4`) are lifted for this input. The character limit in §1 governs instead.
- **What it does: answers questions.** In crew chat it answers questions about a lead ("tell me about Vinay") from the
  same memory. It has a read-only tool that finds a lead by name or phone and returns its memory. It never changes a lead.
- **Activity.** Building memory for a call is logged as "Lead Memory agent: prepared Vinay's memory for the call
  (6 calls, 3 notes)".

### 4. Qualification agent (Rova, renamed and locked)

- **Its record.** Role `first_call` stays (the id is stable). Its name and title become "Qualification agent", it
  keeps the Rova face, and it is marked `locked: True`. Its locked instructions are written by SalesMars. An owner's
  earlier custom Rova instructions are kept on the record under `previous_instructions` for reference but no longer used.
- **Starting calls.** It starts the qualification call when a lead arrives in the **New** stage. This is today's
  new-lead calling and retry logic, unchanged.
- **Reading the result.** On every result of a call it placed, it:
  1. stores the outputs (§2);
  2. if the lead's Qualification section has never been filled and the call was answered, runs the existing
     `extract_facts` on the transcript, applies the result through the existing qualification engine, and sets a
     `qualified_once_at` marker;
  3. if the call was not answered, logs it, and today's retry logic decides the next attempt.
- **When it is "qualified once".** `qualified_once_at` is set only when `extract_facts` returned at least one fact
  from an answered call. A 10-second hang-up or "busy, call me at 6" doesn't freeze an empty section.
  Existing leads that already have `qualification_data` or `communication_summary.answers` are backfilled with
  `qualified_once_at` by a one-off migration, so their next call can't overwrite them. *(Builder's call, confirmed in design.)*
- **Which calls can qualify.** Any answered call on a lead that isn't qualified yet is read by the Qualification
  agent, whoever placed it. That includes a manual "Call now" and an automation step. The facts are credited to the
  Qualification agent. *(Designer's call: the lead gets qualified once, as early as possible.)*
- **Frozen afterwards.** Once `qualified_once_at` is set, the result step is split in two:
  - **Frozen.** These are never written by a call again:
    - `qualification_data`, `communication_summary.answers`;
    - qualification score and temperature;
    - the move to `ai_qualified`.
  - **Still allowed on every call.** These act as they do today:
    - DND / do-not-call;
    - "not interested", which moves the stage to lost;
    - callback and retry scheduling, and tasks;
    - call counters, last call status and the recording link.
  The owner editing the section by hand is still allowed.
- **What stays the owner's.** All settings are locked except on/off. An owner who switched Rova off keeps it off, and
  no calls resume by surprise. It keeps its call, email and meeting actions. *(Designer's call.)*

### 5. Later calls (Follow-up, Proposal and others)

The result of any call made after `qualified_once_at` adds one lead note: `<agent>: <summary>` with the status, a link to the recording and the duration. The note goes through the
existing `call_notes.upsert_call_note`, so it groups with that call's row. It never touches the frozen fields in §4; the "still allowed" actions there run as usual.

The freeze (§4) and these notes apply to **every** call result, whatever the agent's `payload_mode` and provider. Older
agents are not left out. *(Designer's call, from the first anti-goal.)*

### 6. Locked agents in the UI and API

- **The crew page.** It shows both locked agents with a small "Built-in · can't be changed" label.
  - Their settings (name, face, instructions, knowledge, actions, on/off) are read-only.
  - Delete is hidden.
  - Their chat stays available.
- **The API.** Every agent update and delete route refuses a `locked` agent with a clear message, whatever the UI shows.

### 7. Upgrading Sarvam agents to `memory_v2`

- **MCP-built agents.** The Voice agent settings show an "Update to the new call format" button. It:
  1. rewrites the agent's state prompt with the new runtime prompt (fixed business/Brain section plus rules for reading
     `lead_memory` and following `instructions`);
  2. declares the `lead_memory` and `instructions` input variables;
  3. removes the 12 output variables;
  4. commits a new version in Sarvam;
  5. sets `payload_mode: memory_v2`.
  This uses the existing `configure_agent` and `agents.commit` MCP tools.
- **Manual mode.** The same card shows the new prompt and variable list to paste once into Sarvam, and an
  "I've updated it in Sarvam" switch that sets `memory_v2`. Until then the agent stays on `lead_context_v1`.
- **The managed trial master agent.** It moves to `memory_v2` from SalesMars's side, since SalesMars owns it. It
  is shared by every trial workspace, so it can't hold a fixed business section. For it alone, `instructions` starts
  with a business block: agent name, business name and the short agent brief, taken from today's `agent_name`,
  `business_name` and `agent_brief`. The limit is raised to 4 500 characters for this agent. *(Designer's call.)*
- **Dedicated `managed_v1` agents** (configured by SalesMars). SalesMars moves them to `memory_v2` itself, the same
  way it moves the master agent, with their own fixed business section. No owner action is needed. *(Designer's call.)*

### 8. "Who did what"

`crew_feed` already shows calls with an agent. It gains these rows:
- "Lead Memory agent: prepared memory";
- "Qualification agent: qualified <lead>" (with the facts it set) or "…: no answer, retry at <time>";
- "<agent>: added a call note".
Each row links to the call and the lead.

## Constraints

- The database is shared with production. Calls and emails are never triggered from a local test. The backend
  runs locally with `DISABLE_BACKGROUND_JOBS=1`.
- Existing agents keep working unchanged until they are upgraded (§7).
- Summaries and qualification use only what the transcript says. Unknown stays unknown.
- Tests run from `backend/` using the suites named in this repo; baseline failures are already known.

## Left to the builder

- The exact wording of the new Sarvam runtime prompt and of the Qualification agent's locked instructions.
- The memory's text layout, as long as it is newest first and stays inside the limit.
- Whether `lead_memory` is cached per lead or built per call.
- Which face the Lead Memory agent gets.
- Whether Sarvam accepts the larger `lead_memory` value; check against the API, and lower the limit if it doesn't.
