# Voice agent memory_v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every voice call sends lead name, phone, the lead's full memory and per-call instructions. SalesMars reads
every result from the transcript and qualifies a lead only once. Two locked crew agents, the Qualification agent and
the Lead Memory agent, own this work and show it in the crew feed.

**Architecture:**
- A new Sarvam `payload_mode`, `memory_v2`, sits beside `lead_context_v1` and `managed_v1`, which keep working untouched.
- A new `voice_inputs.py` builds `instructions`.
- `lead_memory.py` gains a full-journey builder.
- A new `crew_activity.py` records "who did what", and `crew_feed` shows it.
- `CRMLeadUpdateService.apply` splits frozen fields from still-allowed actions once `qualified_once_at` is set.
- `sarvam_agent_builder` gains an upgrade path to `memory_v2`.

**Tech Stack:** FastAPI + motor (MongoDB), pytest (`-n 0`), React (CRA + craco), Jest/RTL.

**Spec:** `docs/superpowers/specs/2026-12-26-voice-agent-inputs-outputs-design.md`

## Global Constraints

- **Shared database.** The database is shared with production. Never place calls, send emails, call Sarvam, or run
  a migration with `--apply` from a task. Tests use mocks and fakes only.
- **Old modes untouched.** Agents on `lead_context_v1`, `managed_v1` or `legacy` keep today's payload and today's
  result handling, except the freeze in Task 5, which applies to every call result.
- **Input limits.** `lead_memory` is at most 12 000 characters; the oldest items are cut first and the newest call is
  never cut. `instructions` is at most 3 000 characters (4 500 for managed agents).
- **The `lead_context` marker.** `memory_v2` agents keep the `lead_context` input so inbound calls keep working.
  Outbound `memory_v2` calls send exactly this text in it: `OUTBOUND CALL. Use lead_memory and instructions.`
- **Frozen once qualified.** Once a lead has `qualified_once_at`, no call result writes these fields again:
  - `qualification_data`, `communication_summary.answers`;
  - `qualification_score`, `lead_temperature`, `confidence_score`;
  - `qualification_reason`, `disqualification_reason`, `qualification_status`, `lead_status`;
  - a stage move to `ai_qualified`.
- **Still allowed after the freeze.** These keep working on every call:
  - DND / `do_not_call`;
  - stage to `lost` only when the extracted data says `not_interested` or `dnd_requested`, or the engine outcome is JUNK;
  - retries, callbacks and tasks;
  - call counters, last call status, recording, the unreached stage.
- **Locked agents.**
  - Role `first_call` is named "Qualification agent", keeps the face `rova`, and is set `locked: True`.
  - New role `lead_memory` is named "Lead Memory agent", gets the face `pulse`, and is set `locked: True`.
  - A locked agent accepts only `enabled` changes. Every other write is refused with HTTP 409 and the message
    `This is a built-in agent; its settings can't be changed`.
- **UI wording.** The label on locked agents is `Built-in · can't be changed`.
- **Commits.** Commit by explicit paths. Messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never stage `env`, `ai how.txt`, `current agi.md` or `.superpowers/`.
- **Commands.**
  - Backend tests, from `backend/`: `../.venv/Scripts/python.exe -m pytest -q --no-header -p no:cacheprovider -n 0 <files>`.
  - Frontend tests, from `frontend/`: `CI=true npx craco test --watchAll=false <paths>`.

## Review Focus

1. **A follow-up call on an already-qualified lead where the lead says "stop calling me".** `do_not_call` must
   become true and the Qualification answers must stay unchanged. Test it in Task 5.
2. **A lead with 40 calls and long transcripts.** `lead_memory` stays ≤ 12 000 characters and still contains the
   newest call's transcript. Test it in Task 3.
3. **An owner who had switched Rova off.** After the rename and lock migration, `enabled` stays false. Test it in Task 1.
4. **A `memory_v2` call whose callback still carries the 12 old output variables (an agent upgraded halfway).** They
   are ignored, and facts come only from the transcript. Test it in Task 5.
5. **A call placed by an automation step.** `instructions` contains `Automation step: <text>` and the placing agent's
   name, not the first-call script. Test it in Task 4.

---

### Task 1: Locked built-in agents

**Files:**
- Modify: `backend/ai_agents.py`
- Modify: `backend/agent_chat.py`
- Modify: `backend/agent_knowledge.py`
- Modify: `backend/crew_feed.py` (`save_playbook`, and the agent update near line 800)
- Test: `backend/tests/test_locked_agents.py` (new)

**Interfaces:**
- Produces:
  - `ai_agents.LOCKED_ROLES = {"first_call", "lead_memory"}`
  - `ai_agents.LOCKED_MESSAGE = "This is a built-in agent; its settings can't be changed"`
  - `ai_agents.refuse_locked(agent: dict, values: dict | None = None) -> None`. It raises `HTTPException(409, LOCKED_MESSAGE)` when `agent.get("locked")` is true and `values` has any key other than `enabled`. With `values=None` it refuses any write.
  - `ai_agents.ROLE_TITLES["first_call"] == "Qualification agent"`
  - `ai_agents.ROLE_TITLES["lead_memory"] == "Lead Memory agent"`

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_locked_agents.py`. Use the fake-db pattern already used by the `ai_agents` tests (look in `backend/tests/` for an existing `ensure_agents` test and copy its fixture).
  - `test_seed_has_locked_qualification_and_lead_memory`: `ensure_agents` on an empty workspace returns docs where `role=="first_call"` has `name=="Qualification agent"`, `locked is True`, `character=="rova"`, and `role=="lead_memory"` has `name=="Lead Memory agent"`, `locked is True`, `actions==[]`, `categories==[]`.
  - `test_existing_rova_migrates_and_keeps_switch`: a stored `first_call` doc with `name="Rova"`, `instructions="Be brief"`, `enabled=False`, and no `locked`. After `ensure_agents`: `locked is True`, `name=="Qualification agent"`, `instructions==""`, `previous_instructions=="Be brief"`, `enabled is False`.
  - `test_patch_locked_only_enabled`: `refuse_locked({"locked": True}, {"enabled": False})` returns None. `refuse_locked({"locked": True}, {"instructions": "x"})` raises 409 with `LOCKED_MESSAGE`. `refuse_locked({"locked": False}, {"instructions": "x"})` returns None.
  - `test_chat_configure_refused_for_locked`: `AgentTools.configure` on a locked agent raises `ValueError(LOCKED_MESSAGE)`.
  - `test_lead_memory_registry_is_read_only`: `build_registry({"role": "lead_memory", "locked": True, "name": "Lead Memory agent"}, "chat")` contains no entry with `writes` true, no `set_instructions` and no `remember`, and contains `read_lead_memory`.

- [ ] **Step 2: Run the tests.** Command: `../.venv/Scripts/python.exe -m pytest -q --no-header -p no:cacheprovider -n 0 tests/test_locked_agents.py`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - In `ai_agents.py`:
    - Add `lead_memory` to `SPECIALISTS`, with description "Keeps every lead's story (where they came from, calls, transcripts and notes) and gives it to each call. Ask it about any lead." and `"order": 6`.
    - Add `lead_memory` to `CHARACTERS` (`("pulse", "Pulse")`), `KIND_OF_ROLE` (`"lead_memory"`), `KIND_LABELS` (`"Lead memory"`) and `ROLE_TITLES`.
    - Change `ROLE_TITLES["first_call"]` and `ROLES["first_call"]["name"]` to "Qualification agent". New description: "Calls every new lead, reads the call and fills in the Qualification section once."
    - Remove `"pulse"` from `SPARE_CHARACTERS`.
    - The seed gives both locked roles `locked: True`.
    - In `ensure_agents`, add a fix that sets `locked: True` and `name` to the role title for locked roles, and moves non-empty `instructions` to `previous_instructions`. Leave `enabled` as it is. Make sure the existing `CHARACTERS` rename branch doesn't override the locked name.
  - Call `refuse_locked(agent, values)` in `update_agent`, `add_memory` and the memory delete route. Call it in `delete_agent` before the builtin check.
  - In `agent_chat.AgentTools.configure`, raise `ValueError(LOCKED_MESSAGE)` for locked agents.
  - In `agent_chat.build_registry`, for `role=="lead_memory"`, drop entries with `writes` true and skip `remember` / `set_instructions`. Add `read_lead_memory` to `EXTRA`: args `{"lead": string}` (a name or phone). In `dispatch`, find the lead with the same lookup the manager tools use, then return `{"lead_id", "name", "memory": journey_text(...)}` from Task 3. Until Task 3 lands, return `memory_text(await build_memory(...))`.
  - In `agent_knowledge` upload/note/link/drive/delete and `crew_feed.save_playbook`, load the agent and call `refuse_locked(agent)`.

- [ ] **Step 4: Run the tests.** Same command. Expected: PASS. Also run `tests/` files matching `*agent*` and `*crew*` to confirm there are no new failures beyond the baseline.

- [ ] **Step 5: Commit** with the message "Lock the Qualification and Lead Memory agents".

### Task 2: Crew activity log

**Files:**
- Create: `backend/crew_activity.py`
- Modify: `backend/crew_feed.py` (`feed`)
- Test: `backend/tests/test_crew_activity.py` (new)

**Interfaces:**
- Produces: `crew_activity.record(db, ws_id: str, agent: dict, lead: dict | None, kind: str, text: str, ref: str = "") -> None`.
  - It never raises.
  - It writes one row to collection `crew_activity`: `workspace_id`, `agent_id`, `agent_name`, `agent_role`, `lead_id`, `lead_name`, `kind`, `text` (≤ 300 characters), `ref`, `at` (ISO UTC).
  - `agent` can be an agent doc or a `crew_agent` dict.
  - Kinds: `memory_prepared`, `qualified`, `call_result`, `call_note`.
- Produces: `crew_activity.agent_by_role(db, ws_id, role) -> dict`, which returns `{"agent_id", "agent_name", "agent_role"}`.

- [ ] **Step 1: Write the failing tests.**
  - `test_record_writes_row`: the row has `text` truncated to 300 and the fields listed above.
  - `test_record_swallows_errors`: a db whose `insert_one` raises → no exception.
  - `test_feed_includes_activity`: a `crew_activity` row from today appears in `feed()` items as `source=="activity"`, `state=="done"`, `title==text`, with the agent name set.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** `crew_activity.py`. In `crew_feed.feed`, add a find on `crew_activity` with `at >= start` (limit 300) to the `asyncio.gather`, and map each row with `item("activity", row["_id"], row["kind"], "done", row["at"], row["lead_id"], row["lead_name"], row, row["text"], "")`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** with the message "Crew activity log: who did what".

### Task 3: The lead's full journey as memory

**Files:**
- Modify: `backend/lead_memory.py`
- Test: `backend/tests/test_lead_journey.py` (new)

**Interfaces:**
- Produces: `lead_memory.build_journey(db, ws_id, lead, states=None, zone=None) -> dict` with these keys:
  - `entered` (when and source), `stage`, `requirement` (the known answers);
  - `stage_changes`, `calls` (newest first: when, agent, outcome, summary, transcript), `notes` (newest first);
  - `emails` (subject, when), `objections`, `booked`.
- Produces: `lead_memory.journey_text(journey: dict, limit: int = 12000) -> str`.
- Produces: `lead_memory.lead_journey_text(db, ws_id, lead, settings=None, workflow=None) -> str`. It never raises and returns "" on error.
- Reuses `_when`, `fact_text`, `human_notes` (without the `MAX_NOTES` cap: add `limit=None` to `human_notes`), `OUTCOMES`.

- [ ] **Step 1: Write the failing tests.**
  - `test_journey_newest_first_and_sections`: a lead with `created_at`, `source="Meta form"`, two call sessions with `engine_result.call_outcome`, `summary` and `transcript`, two `lead_notes`, and `stage_history` (use the same field `lead_progress.split_stage_change` writes; look it up). The text starts with `LEAD MEMORY (newest first`. It contains `Entered the pipeline:` and `Meta form`, the newer call before the older one, and both transcripts.
  - `test_journey_limit_keeps_newest_call`: 40 calls, each with a 2 000-character transcript. `len(journey_text(j)) <= 12000`, the newest call's transcript is present in full, and the oldest call's isn't.
  - `test_journey_text_never_raises`: `lead_journey_text` with a db whose find raises returns "".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Sessions: query `plivo_call_sessions` sorted by `created_at` −1, limit 100. The agent comes from `crew_agent.agent_name`. The summary comes from `summary` or `engine_result.conversation_summary`. The transcript comes from `transcript`.
  - Emails: read from the same lead fields `lead_story.emails_sent` reads.
  - Cutting to the limit: drop the oldest calls' transcripts first, then the oldest notes, then the oldest calls. Never drop the header, `requirement` or the newest call.
- [ ] **Step 4: Run them.** Expected: PASS. Also run `tests/test_lead_memory*.py` if it exists.
- [ ] **Step 5: Commit** with the message "Lead memory: the whole journey, newest first".

### Task 4: memory_v2 call inputs

**Files:**
- Create: `backend/voice_inputs.py`
- Modify: `backend/plivo_calls.py` (the `lead_context` branch near line 2407; the `start_qualification_call` / `_start_qualification_call` signature)
- Modify: `backend/voice_providers.py` (Sarvam `build_payload`)
- Modify: `backend/voice_config.py` (line 110: allow `memory_v2`)
- Modify: `backend/automations.py` (`do_call`: pass the step's instruction text)
- Modify: `backend/lead_plans.py:669` (allow `memory_v2`)
- Test: `backend/tests/test_voice_inputs.py` (new)

**Interfaces:**
- Consumes: `lead_memory.lead_journey_text` (Task 3) and `crew_activity.record` / `agent_by_role` (Task 2).
- Produces:
  - `voice_inputs.MEMORY_MODE = "memory_v2"`
  - `voice_inputs.OUTBOUND_MARKER = "OUTBOUND CALL. Use lead_memory and instructions."`
  - `voice_inputs.call_instructions(agent: dict | None, call_brief, step_text: str = "", questions=(), business: str = "", limit: int = 3000) -> str`
- Produces: `start_qualification_call(..., step_instruction: str = "")`, a new keyword threaded to the payload builder.
- Produces: the call session stores `payload_mode` and `instructions`.

- [ ] **Step 1: Write the failing tests.**
  - `test_instructions_order`: with `agent={"name": "Ping", "role": "follow_up", "instructions": "Be warm"}`, `call_brief={"text": "Follow up on the proposal", "purpose": "proposal_follow_up"}` and `step_text="Second try"`, the result starts with `This call is placed by Ping (Follow-up agent).`. The brief text comes before `Automation step: Second try`, which comes before `Be warm`.
  - `test_instructions_first_call_questions`: with `questions=["Budget?"]` and a first-call brief, the result contains `Budget?`. With a non-first-call brief it doesn't.
  - `test_instructions_business_block_and_limit`: `business="BUSINESS: Acme"` comes first, and the length stays ≤ `limit`.
  - `test_build_payload_memory_v2`: Sarvam `build_payload` with `payload_mode="memory_v2"` and base `lead_memory` / `instructions` sends `agent_variables` with exactly these keys: `{"lead_name", "lead_phone", "lead_memory", "instructions", "lead_context"}`. `lead_context == OUTBOUND_MARKER`. With `opening_line_ready`, `opening_line` is also sent.
  - `test_build_payload_old_modes_unchanged`: the `lead_context_v1` payload keys are identical to before (`lead_name`, `lead_phone`, `lead_context`).
  - `test_config_accepts_memory_v2`: `voice_config` validation accepts `payload_mode="memory_v2"`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Write `call_instructions` per the spec's §1 order. Role titles come from `ai_agents.ROLE_TITLES`. Truncate from the end of the agent's own instructions first.
  - In `plivo_calls`, add a `memory_v2` branch before the `lead_context_v1` branch. It:
    1. builds `lead_journey_text`;
    2. loads the placing agent doc from `crew["agent_id"]`;
    3. sets `base_payload["lead_memory"]`, `["instructions"]` and `["lead_name"]`;
    4. stores `payload_mode`, `instructions` and `lead_memory_chars` on the session;
    5. calls `crew_activity.record(db, ws_id, await agent_by_role(db, ws_id, "lead_memory"), lead, "memory_prepared", f"Prepared {name}'s memory for the call ({n} calls, {m} notes)", session_id)`.
  - The managed variant (`voice_agent_type` master or dedicated with `memory_v2`) passes `business=` built from `managed_voice.call_variables(...)` fields (`agent_name`, `business_name`, `agent_brief`) and `limit=4500`.
  - `automations.do_call` passes `step_instruction=row.get("message") or row.get("text") or ""`. Use whichever field `step()` stores the instruction in.
- [ ] **Step 4: Run them.** Expected: PASS. Also run `tests/test_automations*.py`, `tests/test_sarvam*.py` and `tests/test_voice*.py` and compare with the baseline.
- [ ] **Step 5: Commit** with the message "memory_v2 call inputs: lead memory and per-call instructions".

### Task 5: Call results, frozen once qualified

**Files:**
- Modify: `backend/qualification_service.py` (`QualificationWebhookController.process`, `CRMLeadUpdateService.apply`)
- Test: `backend/tests/test_qualified_once.py` (new)

**Interfaces:**
- Consumes: session `payload_mode` and `crew_agent` (Task 4), `crew_activity.record` (Task 2).
- Produces:
  - `qualification_service.FROZEN_FIELDS`, a tuple of the field names in Global Constraints.
  - `qualification_service.frozen_updates(updates: dict, lead: dict, data: dict, result) -> dict`. It returns `updates` with the frozen keys removed, `communication_summary.answers` restored from `lead`, and the `status` move to `ai_qualified` dropped. `status: "lost"` is kept only when `data.not_interested`, `data.dnd_requested` or the outcome is JUNK.
- Produces: the lead field `qualified_once_at` (ISO), set in the same write.

- [ ] **Step 1: Write the failing tests.** Drive `CRMLeadUpdateService.apply` with the fake db and the `CallResult` / `QualificationResult` builders used by the existing qualification tests (copy their fixtures).
  - `test_first_answered_call_with_facts_sets_qualified_once`: no `qualified_once_at`; connected; data has a `requirement` → the update sets `qualified_once_at` and `qualification_data`.
  - `test_answered_call_without_facts_does_not_freeze`: connected, empty data → no `qualified_once_at`.
  - `test_later_call_keeps_answers_but_acts_on_dnd`: the lead has `qualified_once_at`, `qualification_data.budget=500000` and answers `{"budget": "INR 500,000"}`. The new call has data `budget=300000` and `dnd_requested=True`. After the update: `qualification_data` and answers are unchanged, `do_not_call is True`, and a note was upserted whose `summary` is the call summary.
  - `test_later_call_callback_still_scheduled`: frozen lead; result `next_action="CALLBACK"` → `qualification_call.status=="scheduled"`.
  - `test_later_call_unqualified_does_not_move_to_lost`: frozen lead; engine `lead_status=UNQUALIFIED`, `not_interested` false → `status` not set to lost.
  - `test_memory_v2_ignores_agent_variables`: in `process`, a session with `payload_mode="memory_v2"` and a callback with `final_agent_variables={"budget": "1 crore"}` → `call.extracted_data` is empty before `extract_facts` runs. Mock `extract_facts` and assert on its `call` argument.
  - `test_note_author_is_placing_agent`: a session with `crew_agent.agent_name="Ping"` → the upserted note has `author=="Ping"`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In `process`, after loading `session`, if `(session or {}).get("payload_mode") == "memory_v2"`, set `call.extracted_data = {}` (keep `call.summary` / `callback_requested` from the provider).
  - Pass `session` to `apply` as a new keyword `session=None`.
  - In `apply`, compute `frozen = bool(lead.get("qualified_once_at"))`. If frozen, set `updates = frozen_updates(...)`. If not frozen and the call was answered (`CONNECTED` or `CALLBACK_REQUESTED`) and `validated_facts` has any non-null fact other than `dnd_requested` / `not_interested`, set `updates["qualified_once_at"] = now`.
  - Note author: `(session or {}).get("crew_agent", {}).get("agent_name") or "Qualification agent"`.
  - After the write, record crew activity:
    - `qualified` when `qualified_once_at` was just set, with text `Qualified {name}: {short facts}`, credited to `agent_by_role("first_call")`;
    - otherwise `call_result`, with text `{outcome text}` plus `· next try {next_try}` when set, credited to the placing agent.
- [ ] **Step 4: Run them.** Expected: PASS. Then run every `tests/test_qualification*.py`, `tests/test_plivo*.py` and `tests/test_sarvam*.py` and compare with the baseline (`test_plivo_calls` has known failures).
- [ ] **Step 5: Commit** with the message "Qualify a lead once; later calls add notes and still act on DND and callbacks".

### Task 6: Backfill qualified_once_at (script only)

**Files:**
- Create: `backend/migrate_qualified_once.py`
- Test: `backend/tests/test_migrate_qualified_once.py` (new)

**Interfaces:**
- Produces: `async def backfill(db, apply: bool = False) -> dict`, returning `{"matched": int, "updated": int}`. A lead matches when it has no `qualified_once_at` and has a non-empty `qualification_data` or `communication_summary.answers`. It sets `qualified_once_at` to the lead's `last_call_at` or `updated_at`.
- CLI: `python migrate_qualified_once.py` is a dry run. `--apply` writes. It loads `.env` like the other `migrate_*.py` scripts.

- [ ] **Step 1: Write the failing tests.**
  - `test_dry_run_writes_nothing`: matches are counted and `update_many` is not called.
  - `test_apply_sets_marker`: three leads (with answers, with data, empty) → `updated == 2`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, following `migrate_workspace_modules.py` for the CLI shape.
- [ ] **Step 4: Run them.** Expected: PASS. **Do not run the script against the real database.** The owner runs it.
- [ ] **Step 5: Commit** with the message "Script to mark already-qualified leads".

### Task 7: Sarvam agents: the memory_v2 prompt and the upgrade path

**Files:**
- Modify: `backend/voice_api.py`: add `memory_runtime_prompt(business_name, offer, objective, instructions)` and `memory_setup_prompt(...)`
- Modify: `backend/sarvam_agent_builder.py`:
  - `MEMORY_INPUT_VARIABLES`;
  - `verify_agent(check, inputs=None, mode="lead_context_v1")`;
  - `upgrade_agent(db, ws_id)`;
  - new agents are created as `memory_v2`;
  - routes `POST /workspaces/{ws_id}/voice-providers/sarvam/upgrade` and `POST /workspaces/{ws_id}/voice-providers/sarvam/manual-upgraded`
- Modify: `backend/managed_voice.py`: `master_prompt_v2()` and `managed_payload_mode()`, which reads env `SARVAM_MASTER_PAYLOAD_MODE` (default `managed_v1`)
- Modify: `scripts/setup_sarvam_master_agent.py` (if present): a `--memory-v2` flag that creates the master with the memory_v2 inputs and prompt
- Test: `backend/tests/test_sarvam_memory_upgrade.py` (new)

**Interfaces:**
- Produces:
  - `MEMORY_INPUT_VARIABLES`: `lead_name`, `lead_phone`, `lead_memory`, `instructions`, `lead_context` (the inbound marker).
  - `upgrade_agent` returns `{"current": version, "payload_mode": "memory_v2"}`.
  - `memory_setup_prompt` returns the text the owner pastes in manual mode. It lists the five inputs, says to delete the 12 output variables from `SARVAM_QUALIFICATION_OUTPUTS`, and includes `memory_runtime_prompt`.
- `memory_runtime_prompt` keeps `# ROLE`, `# BUSINESS AND OFFER`, `# BUSINESS-SPECIFIC INSTRUCTIONS` and `INBOUND_PROMPT_BASIC` as they are in `sarvam_runtime_prompt`. It:
  - replaces `# CALL INPUTS` with the `lead_memory` and `instructions` description;
  - says to follow `instructions` for this call, treat `lead_memory` as reference data and never re-ask what it already answers;
  - replaces `# RESULT` with "Do not fill any output variables. SalesMars reads the transcript."

- [ ] **Step 1: Write the failing tests.** Fake the MCP client: record every tool call and return canned `get` / `commit` / `versions`.
  - `test_upgrade_calls_mcp_in_order`. The expected MCP calls, in order:
    1. `configure_agent` adding `lead_memory` and `instructions` variables and setting each of the 12 outputs to `None`;
    2. `configure_agent` `prompt_edits` replacing the old `# CALL INPUTS` block and the old `# RESULT` block, using the exact text `sarvam_runtime_prompt` generates;
    3. `agents.get`;
    4. `agents.commit`.
    The saved config then has `payload_mode=="memory_v2"` and the new `app_version`.
  - `test_upgrade_falls_back_to_append_when_edit_fails`: `prompt_edits` raises a 422 `SarvamBuilderError`, so it calls `prompt_append` with `memory_runtime_prompt(...)` instead.
  - `test_verify_memory_v2_requires_inputs_not_outputs`: an agent with the five inputs and no outputs passes `verify_agent(check, MEMORY_INPUT_VARIABLES, "memory_v2")`. One missing `lead_memory` fails.
  - `test_manual_upgraded_switch`: `POST manual-upgraded` sets `payload_mode="memory_v2"` with no MCP calls. It refuses (422) when the config is not Sarvam manual (`lead_context_v1`).
  - `test_new_agent_created_as_memory_v2`: `connect_created_agent` saves `payload_mode=="memory_v2"`, and `create_agent` writes `memory_runtime_prompt`.
  - `test_managed_payload_mode_env`: `managed_payload_mode()` returns `managed_v1` by default and `memory_v2` when the env says so. `managed_config()` returns that mode.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `upgrade_agent` requires a connected Sarvam sign-in and fails with `SarvamBuilderError(409, "sign_in_required", ...)` without one.
  - Commit with the description "Updated to the new call format by SalesMars".
  - Then call `set_calling_version` and set `payload_mode`.
  - `republish_agent` uses `verify_agent(..., mode=config["payload_mode"])` for both modes.
- [ ] **Step 4: Run them.** Expected: PASS. Also run `tests/test_sarvam*.py` and `tests/test_managed_voice*.py` against the baseline.
- [ ] **Step 5: Commit** with the message "Sarvam: new call format prompt and upgrade from SalesMars".

### Task 8: Frontend: locked agents and the upgrade card

**Files:**
- Modify: `frontend/src/pages/sections/AgentPage.jsx`, `CrewTeam.jsx`
- Modify: `frontend/src/pages/sections/VoiceAgent.jsx` (or `SettingsVoice.jsx`, wherever the Sarvam agent card is shown)
- Modify: the backend public agent shape so `locked` and `payload_mode` reach the UI. Check `ai_agents.team` and `voice_config.public_config`.
- Test: `frontend/src/pages/sections/LockedAgent.test.jsx` (new) and additions to `SettingsVoice.test.jsx`

**Interfaces:**
- Consumes:
  - `agent.locked` from the team API;
  - `config.payload_mode` and `needs_sign_in` from the Sarvam provider/versions API;
  - `POST .../sarvam/upgrade`, `POST .../sarvam/manual-upgraded`;
  - `GET` of the manual prompt. Add `memory_setup_prompt` to the existing endpoint that serves `sarvam_setup_prompt`, under key `memory_setup_prompt`.

- [ ] **Step 1: Write the failing tests.**
  - `locked agent shows built-in label and no editing`: render `AgentPage` with `agent.locked=true`. It shows `Built-in · can't be changed`, there's no "Delete agent" menu item, the instructions editor is read-only or absent, and the on/off switch is present.
  - `lead memory agent chat available`: the chat input renders for a locked agent.
  - `sarvam card offers upgrade when signed in`: config `payload_mode="lead_context_v1"` and signed in → the button "Update to the new call format" posts to `/sarvam/upgrade`.
  - `sarvam card shows paste prompt in manual mode`: not signed in → the prompt text appears with a Copy button, and the "I've updated it in Sarvam" switch posts to `/sarvam/manual-upgraded`.
  - `no upgrade card on memory_v2`: `payload_mode="memory_v2"` → the card text says `Using the new call format`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, using the existing card and button styles in those files (no new CSS file unless needed). Text is sentence case, as in the rest of Settings.
- [ ] **Step 4: Run them.** Expected: PASS. Run the full frontend suite (baseline: 5 known failures in Crew.test ×3, MetaAttribution and useReminderNotifications) and check that the build still compiles (tail of the frontend dev server output).
- [ ] **Step 5: Commit** with the message "Crew and voice settings: locked agents and new call format upgrade".
