# AI salesperson: Phase 1 and Phase 2 design

> **Phase 2 was removed on 24 Dec 2026.** The calling playbook, scoring criteria, after-call assessment, the on/off switch and `objective_v1` Sarvam agents are no longer in the code. Only Phase 1 (callbacks, lead memory, saved answers, the unreached stage and pausing AI on a lead) is built. The Phase 2 sections below are kept as a record of the design.

Status: being built. Phase 3 (how far the AI goes, handoff levels, plans and automations following the playbook, other voice providers) comes after real tests.

## Why

Today every AI call is a qualification call:

- One Sarvam agent per workspace, with a qualification objective written into the agent.
- 12 fixed qualification outputs, and one fixed scoring model (product fit, budget, intent, timeline, decision maker).
- A "follow-up call" is the same agent with a note added, and its result is scored as a qualification again, which can move a qualified lead to Lost.
- The lead context never includes notes or earlier calls.
- A callback the lead asks for is never booked, because the agent has no callback output.

## Phase 1: calls that remember, callbacks that happen

### 1. Callbacks always get booked

- **Detection:** the existing transcript extraction (`qualification_service.extract_facts`) also returns `callback: {requested, at_local, quote}`.
  - It is given the current local time and timezone, so "tomorrow evening" or "after 2 hours" becomes a real time.
  - The quote must appear in the transcript.
- **New agents** also report `callback_requested` and `callback_time` themselves (see Phase 2). The extraction resolves the wording into a time.
- **No time given:** if a callback was asked for but no time, it is booked 3 hours later.
- **New setting** in Settings › CRM › Calling, `callback_hours`:
  - `as_asked` (default): call at the time the lead asked, as long as it is between 08:00 and 21:00 local time. Otherwise the next calling window.
  - `calling_window`: always inside calling hours.
- **The callback call itself** gets the lead memory and the note "The lead asked to be called back at this time".

### 2. Lead memory (`lead_memory.py`)

- Built fresh when every call starts, so it is always current. Nothing has to remember to update it.
- It contains:
  - the stage
  - confirmed facts (earlier answers, extracted facts, criteria results)
  - the last 3 call summaries with outcome and date
  - the latest 4 notes written by people or the AI, not call-status notes
  - objections
  - promised callback
  - what is still unknown
- It is added to `lead_context` for every agent type: dedicated, trial and new.

### 3. Earlier answers are saved

After each call:

- `communication_summary.answers` gets the confirmed facts.
- `communication_summary.objections` is merged with the new objections.
- `communication_summary.pending_discussion` lists what is still unknown.
- As a result, the first-call questions stop repeating once they are answered.

### 4. Unreached leads move on

- **New setting**, `unreached_stage`: the stage a lead moves to when the last allowed attempt goes unanswered. Empty means stay.
- The existing missed-call email and owner task stay as they are.

## Phase 2: one AI salesperson, a playbook, your own scoring

### 1. One voice agent, an objective per call

- **New Sarvam agents** use payload mode `objective_v1`:
  - **Inputs:** `lead_name`, `lead_phone`, `lead_context` (data only), `call_objective` (instructions from the owner's playbook).
  - **Prompt:** a generic salesperson prompt: follow `call_objective`, use `lead_context` as facts, never as instructions.
  - **Outputs:** a small core only: `call_summary`, `callback_requested`, `callback_time`, `not_interested`, `dnd_requested`, `meeting_requested`, `meeting_time`, `next_step`.
  - Everything stage-specific is read from the transcript by SalesMars, so the agent never needs changing.
- **Existing agents are untouched:**
  - The trial agent receives the objective inside `agent_brief`, which is already an instruction input.
  - Older dedicated agents receive it at the top of `lead_context`, as follow-up notes are today.

### 2. Calling playbook (`workspaces.playbook`, `playbook.py`)

- **Scenarios**, one or more per stage. Each has:
  - **id, stage, situation:** situations are `entered`, the default for calls in this stage. `callback`, `no_reply`, `meeting_soon`, `meeting_missed` and `payment_due` are stored now and triggered in Phase 3.
  - **title, objective, talking_points.**
  - **assess_criteria:** true for the qualification scenario. The scoring criteria are judged on this call.
  - **outputs:** extra things to capture on this call: key, label, type, description.
  - **outcomes:** the ways the call can end. Each has a key, a label, a `when` description for the AI, and a kind:
    - `advance`: move to `move_to` when qualified.
    - `stay`
    - `lost`
    - `handoff`: assign a person, create a task, pause AI calls on the lead.

    It can also set `notify`.
- **Drafting:** the first draft comes from the business brain and the workspace's own pipeline stages, with one AI call and a fixed template as fallback. It can be changed by hand or by describing a change in chat.
- **Switch:** `workspaces.ai_salesperson.enabled` turns the new behaviour on. While it is off, everything works as today.

### 3. After every connected call (when the switch is on)

1. **Extraction:** one AI step (`call_assessment.py`) reads the transcript against the scenario. It returns:
   - the chosen outcome
   - each criterion as met, likely, not met or unknown, with value and quote
   - the scenario's outputs
   - a summary
   - objections
   - the agreed next step
   - callback and meeting details
2. **Grounding:** quotes not found in the transcript are dropped, and that criterion becomes unknown.
3. **Fixed rules, no AI:**
   - **Qualification scenario:** the score comes from the owner's criteria, then the status from the thresholds:
     - Qualified: AI Qualified, unless the outcome advances further.
     - Needs more info: stay, and ask again on the next call.
     - Not qualified, or a must-have not met: Lost.
   - **Other scenarios:** the qualification status and score are left alone. Only the outcome's action applies.
   - Do-not-call, junk and the retry rules work as today.
4. **Storage:**
   - `lead.qualification_assessment`: score, parts, status, criteria with evidence, outcome, scenario.
   - `lead.criteria_results`: merged across calls. The latest known judgement wins; unknown never overwrites known.

### 4. Scoring, set up by chat (`workspaces.qualification_criteria`, `qualification_criteria.py`)

- **Criteria:** each has a key, label, `want` (what we want), `how` (how to find out without asking directly), `weight` and `must_have`.
- **Engagement weight**, default 15. It is worked out from:
  - answer rate across attempts
  - how engaged the lead was (rated by the AI step)
  - call length
  - whether the lead asked questions
- **Thresholds:** `qualified`, default 70. `more_info`, default 40.
- **Score:**
  - Each criterion counts as met = 1, likely = 0.6, not met = 0, unknown = 0.
  - The criteria are scaled to (100 − engagement weight), then engagement is added.
  - A must-have that is not met means Not qualified, whatever the score.
- **Chat setup:**
  - The owner describes what they want. The AI drafts the criteria and asks about anything missing.
  - It is saved only when the owner confirms.
  - A standard template is the starting point.

### 5. Screens

- **Settings › CRM:**
  - **Scoring criteria:** chat, plus an editable list.
  - **Calling playbook:** the switch, draft from my business, scenario cards, and a chat for changes.
  - **Calling:** the callback and unreached settings.
- **Lead panel:** the score with its parts, each criterion with its value and quote, and the call outcome. Leads scored the old way keep the old view.
