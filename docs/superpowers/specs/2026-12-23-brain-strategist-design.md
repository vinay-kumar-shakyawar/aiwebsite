# Brain and Strategist: design

**Date:** 23 Dec 2026.
**Status:** design, waiting for the owner's approval.
**Context:**
- This comes first in the owner's new order: (1) Brain and Strategist, (2) the AI Manager controls the whole app, including from Claude, ChatGPT and other MCP clients, (3) invoice and receipt templates.
- The overall direction is in [ImprovedPlan.md](../../../ImprovedPlan.md).
- What already exists is described in [Cversion1.md](../../../Cversion1.md).

## 1. Why

SalesMars should work like a sales head. Two parts of that don't work yet:

- **The Brain feels like a form.**
  - About 20 input boxes and a Save button. It shows which fields exist, not what the AI knows.
  - It has its own scripted 6-question chat, separate from the AI Manager.
  - It has three separate approval queues.
  - Company details are stored in two places.
  - It has bugs that lose data.
- **The Strategist writes text nobody uses.**
  - A 12-question interview produces a 12-month plan.
  - The daily plan reads only a 600-character summary of it, and the tasks it creates never run.
  - It never looks at real results.

The owner wants the Strategist to be **the source of the whole sales process**. It should:
- read all sales data: lead history, transcripts, notes, which ad each lead came from, junk counts, time spent in each stage, and which leads converted and how fast;
- produce **short, critical insights**, plus **a 3-month strategy with key milestones**. For example: reach 200 leads a month, fix stage problems, and point out lead-quality issues;
- say how to move stuck groups of leads forward, for example "qualified but not responding";
- say what must change in how the voice agent handles calls.

## 2. Goals

1. **Brain as a readable page: "What SalesMars knows about you".**
   - The knowledge is shown as statements that can be edited in place, with where each came from where known.
   - The AI Manager chat sits beside it.
   - One "Needs your OK" list.
   - No form and no JSON editor.
2. **One approval list ("Needs your OK")** for Brain suggestions, Brain learning proposals and Strategist insights. It appears on the Brain page, the Strategist page and Home.
3. **Strategist report:**
   - numbers worked out by code from stored data;
   - one AI step that reads those numbers plus sample transcripts and notes, and writes 3–7 insights and a 3-month goals plan;
   - each insight has evidence, and an optional action applied only when the owner presses **Apply**.
4. **The Strategist runs:**
   - every Monday morning;
   - after every 30 finished calls since the last report;
   - whenever the owner asks, from the page or by chat.
5. **The AI Manager can read and change every Brain section and every Strategist output.** This also starts priority 2.
6. **Fix the Brain bugs:**
   - the starter brain is saved under the wrong names;
   - finishing the Brain chat overwrites newer data;
   - PUT /brain accepts anything and has no lock while the brain is building;
   - the manager replaces lists instead of merging them;
   - `get_workspace_settings` reads the organisation under the wrong names.

## 3. Non-goals (later work)

- **Editable cadence** (attempts, gaps, give-up rules per stage). This is step 4 of ImprovedPlan. Until then, an insight about cadence can apply only to settings that already exist: `max_attempts`, calling window, `callback_hours`, `unreached_stage`. Otherwise it is advice only.
- **The MCP server for outside clients.** That is the next project. This one only adds Manager tools to the single registry, which that server will offer.
- **Invoices and receipts.**
- **Changing Meta ads from SalesMars.** Insights about ads are advice only.
- **Applying insights automatically.** The owner chose to always Apply by hand for now.

## 4. Anti-goals (a failure even if it works)

- Made-up numbers. Every number shown comes from code, never from the AI.
- A long report. Aim for no more than 7 insights, each 1–2 lines plus a suggested action.
- Anything changing without the owner pressing Apply.
- A new form or questionnaire in place of the old one.
- A new approval queue next to the existing ones. The list must merge them.

## 5. Constraints

- Live app with real customers. Existing `workspaces.brain`, `sales_strategy`, `roadmap`, `strategy_summary` and `sales_profile` must keep working; any change to their layout needs a migration that is safe to run twice.
- The Phase 1 and 2 work (playbook, criteria, assessment) is uncommitted. It has to be committed and deployed first (ImprovedPlan step 0), because Strategist voice-agent actions write to the playbook.
- The AI key can fail (it returns 401 locally today). The numbers and the rule-based insights must still appear; the report says "AI unavailable".
- Stack:
  - backend: FastAPI with motor;
  - tests: pytest using `tests/fake_mongo.py`;
  - frontend: React CRA (craco), tests with `npx craco test`.
- Commit only when the owner asks.

## 6. Approaches considered

| # | Approach | Trade-off | Decision |
|---|---|---|---|
| 1 | **Code works out the numbers, the AI explains them.** Plain code computes the metrics; one AI step writes the insights and goals from those numbers plus sample transcripts and notes. | Numbers are always right, it still partly works when the AI is down, and it's cheap. It only finds what we chose to measure. | **Chosen by the owner** |
| 2 | **A Strategist agent that investigates freely** using read tools. | Flexible, but costly, its numbers can be wrong, it fails completely when the AI is down, and it's hard to check. | Rejected |
| 3 | **Numbers and fixed rules only, no AI.** | Cheap and dependable, but it can't read transcripts, so it gives no voice-agent advice and no "why". | Rejected. Its rules are kept as the fallback for approach 1. |

## 7. Design

### 7.1 Strategist data: what is measured

New module `backend/strategist_metrics.py`: database reads, no AI. It produces one `metrics` object for a period (default: the last 30 days, compared with the 30 days before). **It reuses `crm_performance.py`** (`PerformanceTotals`, `canonical_calls`, `ANSWERED_OUTCOMES`/`ANSWERED_STATUSES`, `stage_seconds`, its converted rule `status=="won"` or `customer_status=="customer"` or `converted_at`, and its qualified rule `qualification_call.qualification_status` or `lead_status` QUALIFIED/SALES_READY), so the Strategist and the Performance page always show the same figures. It adds only what Performance lacks (per-ad breakdown, stuck groups, voice signals, goal progress). It reads only what is already stored:

| Metric | Source |
|---|---|
| Leads per week and month, in total and by source | `crm_leads.created_at`, `acquisition_channel` / `source` |
| Leads by Meta campaign, ad set and ad | `meta_campaign_name`, `meta_adset_name`, and the ad name fields (see `meta_fields.py` and `LEAD_CAMPAIGN_FIELDS` in `crm.py`) |
| Junk count and junk rate, per source and per ad | `qualification_call.qualification_category == "junk"` |
| Qualified rate, per source and per ad | Performance's qualified rule (see above) |
| Answer rate, never-answered %, attempts until first answer | `crm_performance.canonical_calls` (merges `plivo_call_sessions`, `crm_call_logs` and legacy `qualification_call`), per lead |
| Days spent in each stage (median and slowest 25%), and how many leads are stuck in each stage | `stage_history[]` entries `{from, to, at}` and `created_at`. A lead is stuck when it has been in its stage longer than 2× the median and more than 3 days. |
| Conversion: won count and days from created to won, overall and by source | `status == "won"`, `converted_at` |
| Lost reasons (top 5) | `lost_reason` |
| Stuck groups, each with a count and up to 10 lead ids | Fixed rules, for example: "qualified, no answered call or reply in 7+ days"; "new, never answered after the maximum attempts"; "proposal stage more than 2× median" |
| Voice agent signals | call_assessment objections, callbacks asked for versus callbacks placed, and calls that ended with "not interested" in under 60 seconds |
| Progress towards goals | the same metrics compared with `strategy_goals` |

**Rules to respect:**
- Test leads and archived/trashed leads (`deleted_at` set; use `crm.lead_query`) are excluded.
- Every metric carries its sample size.
- Any rate based on fewer than 10 leads is marked `low_sample`, and the AI is told not to draw conclusions from it.

**Transcript sample for the AI step:**
- At most 15 connected calls from the period.
- Calls ending in lost or not-qualified, very short calls and calls with objections are picked first.
- Each transcript is cut to 1,500 characters.
- The latest 20 human notes are included as well.

### 7.2 Strategist report: what is produced

New module `backend/strategist.py`. The report is stored in a new collection, `strategist_reports`:

```json
{
  "workspace_id": "…", "created_at": "…", "trigger": "weekly|calls|manual",
  "period": {"from": "…", "to": "…"},
  "metrics": { …from 7.1… },
  "ai": "ok|unavailable",
  "summary": "One sentence: the state of sales this period.",
  "insights": [
    {"id": "ins_…", "area": "volume|lead_quality|contact|stage|conversion|voice_agent",
     "title": "71% of new leads never answered (52 of 73)",
     "evidence": "From call records 23 Nov–22 Dec; median 4 attempts.",
     "suggestion": "Call within 5 minutes of the lead arriving and let leads that can't be reached move to No response.",
     "action": {"tool": "update_calling_settings", "args": {"initial_delay_seconds": 300, "unreached_stage": "no_response"},
                "preview": "First call 15 → 5 min; unreached leads move to No response"} ,
     "lead_ids": ["…"],
     "status": "pending|applied|dismissed|noted", "decided_at": null, "decided_by": null}
  ],
  "goals_proposal": [ {"key": "leads_per_month", "label": "Leads per month", "baseline": 90, "target": 200, "by": "2027-03-31"} ]
}
```

**How the insights are built:**
1. **Rule-based insights first.** Fixed thresholds over the metrics, for example: never answered above 50%, junk rate above 30% for an ad with 10 or more leads, a stuck group of 5 or more, leads per month below the goal. These always run, even when the AI is down.
2. **One AI step:** `llm_service.generate_json`.
   - **Input:** the metrics, the rule-based insights, the transcript and note sample, current goals, the business summary (`business_facts`), the playbook scenario titles and objectives, and the list of allowed actions (below).
   - **Output:** a summary, 3–7 insights and `goals_proposal`.
   - **Checks on the output:**
     - Any insight that quotes a number must use a number found in `metrics`. Otherwise the number is replaced by the code's figure, or the insight is dropped.
     - An action must use a tool and arguments from the allowed list, checked with `jsonschema`. An invalid action is removed and the insight is kept as advice only.
   - **On failure:** the report keeps the rule-based insights and is marked `ai: "unavailable"`.

**Allowed actions.** These are Manager registry tools only, so Apply works exactly like an AI Manager action. They are checked again at Apply time.

| Insight area | Action |
|---|---|
| Contact timing | `update_calling_settings`. **Fix first:** today it builds `CallingSettings` from only mode, delay, timezone and window, so the model defaults (`callback_hours="as_asked"`, `unreached_stage=""`) overwrite the saved values. Change it to send only the fields given and keep the rest, then extend it to `max_attempts`, `callback_hours` and `unreached_stage`. |
| Voice agent | new tool `update_playbook_scenario`: changes a scenario's objective or talking points. That is what reaches the agent as `call_objective` or `lead_context`. |
| What the Brain knows | new tool `update_brain` (see 7.4). For example, add an objection with its answer, or a rule. |
| Stuck groups | `create_followup` or `update_lead` (stage) for each listed lead. One insight action becomes one tool call per lead. **Pressing Apply after seeing the preview is the confirmation**: Apply runs the calls through the Manager executor directly, with the insight's `lead_ids` treated as already read and the confirmation gate passed (the chat-only `propose_changes` round is not used here). |
| Lead quality and ads | no action. Shown with a **Noted** button. |

**When it runs:**
- **On a schedule.** A Strategist check runs inside the existing `sales_leadership.leadership_loop` tick (every 5 minutes) but with **its own workspace query**: every active workspace with at least 5 leads in the period. It does not need a `sales_profile` (the loop's current `sales_profile.organisation` filter applies only to the morning review). Check: is it Monday after 09:00 local time, with no report yet this week?
- **After 30 calls.** The same check counts finished `plivo_call_sessions` since the last report.
- **Manual:** `POST /workspaces/{ws}/strategist/run`, or the Manager tool `run_strategist`.
- Only one run per workspace at a time; if one is running, return the running one.
- A workspace with fewer than 5 leads in the period gets a short "not enough data yet" report, without calling the AI.

**3-month goals.**
- They are stored in their **own field**, `workspaces.strategy_goals`: `[{key, label, baseline, target, by, set_at}]`. Not inside `sales_strategy`, because `sales_leadership.sales_strategy()` still rewrites that whole object (called by onboarding, `POST /roadmap` and `generate_sales_strategy`). Those callers keep working and stay hidden; onboarding's wording "month-by-month sales plan" changes to "your first Strategist report", and onboarding starts a Strategist run once leads exist.
- The allowed keys are those that can be measured from the metrics:
  - `leads_per_month`
  - `qualified_rate`
  - `answer_rate`
  - `junk_rate`
  - `days_in_stage:<stage>`
  - `won_per_month`
  - `revenue_per_month`, from receipts
- The Strategist proposes goals through `goals_proposal`, which appears in "Needs your OK". The owner can also set or change them by chat (Manager tool `set_strategy_goals`).
- The page shows actual progress against each goal.
- The old 12-month `sales_strategy.months` is kept in the data but no longer shown. `sales_profile` is no longer needed for the Strategist; it keeps feeding `business_facts` where it exists.

**What reads the Strategist.**
- `ai_ops.strategy_prompt` stops reading the 600-character `strategy_summary`. It reads instead:
  - the goals, each with its actual number;
  - the titles of the latest report's insights that are pending or applied, at most 5.
- `business_facts` stays as it is.
- The Strategist crew agent (Orbit) gets the latest report through its knowledge, so in chat it answers with the real numbers.

### 7.3 One "Needs your OK" list

There is no new collection. Instead, a read model at `GET /workspaces/{ws}/approvals` merges **every** existing waiting item into one list. That includes what Home's needs block shows today (`Home.jsx` ~L107-184), so Home switches to this endpoint and there is truly one list:

| Kind | Source | Approve | Dismiss |
|---|---|---|---|
| `brain_suggestion` | pending `brain_suggestions` | the existing accept handler | the existing dismiss handler |
| `brain_proposal` | pending `brain_proposals` | the existing approve handler | the existing reject handler |
| `strategist_insight` | pending insights with an action, from the latest 2 reports | runs the action through the Manager executor | marks it dismissed |
| `strategist_goals` | a pending `goals_proposal` | saves the goals | discards them |
| `daily_plan` | ai_ops actions `awaiting_approval` | the existing ai_ops approve handler | the existing cancel handler |
| `lead_plan` | pending Orbit lead plans | the existing lead-plan approve handler | the existing reject handler |
| `meeting_request` | meeting requests shown on Home today | the existing handler | the existing handler |
| `crew_question` | open crew questions (`agent_questions`) | answer opens the question | the existing dismiss |

The builder reads the handlers Home calls today and routes to them unchanged.

- Every item has the same shape: `{kind, id, title, detail, preview, created_at}`.
- `POST /workspaces/{ws}/approvals/{kind}/{id}` takes `{decision: "approve"|"dismiss"}` and passes it to the handler above.
- Insights with no action appear on the Strategist page only, not in this list.
- **Pile-up rule:** Brain suggestions older than 30 days are dismissed automatically with the reason "expired", and at most 20 are shown.
- The list appears:
  - on the Brain page, in the right column;
  - on the Strategist page, as a top strip;
  - on Home, as a count plus the first 3 items.

### 7.4 The Brain page

`frontend/src/pages/sections/Brain.jsx` is rebuilt as a **readable view**. The data stays in `workspaces.brain` with its current sections.

```
┌ What SalesMars knows ─────────────────────┬ Chat (AI Manager) ───────┐
│ What you sell                    website ✎│                          │
│  Websites, CRM, AI lead qualification     │                          │
│ Who buys                                  ├ Needs your OK (3) ───────┤
│  Real-estate agencies, 5–50 staff  ✎      │ • …           [OK][No]   │
│  Objection: "already have a CRM"  learned │                          │
│ How we talk                         you ✎ │                          │
│ Goals & limits                         ✎  │                          │
│ Rules & lessons                        ✎  │                          │
│ Website: trained 12 Dec  [Re-read site]   │                          │
└───────────────────────────────────────────┴──────────────────────────┘
```

**Sections, all from the existing data:**
- What you sell (`business_profile`)
- Who buys (`audience.icps`)
- How we talk (`brand_identity`)
- Goals & limits (`goals_constraints`)
- Rules & lessons (`decision_memory`)

**Editing:**
- Each statement shows as text. Pressing ✎ turns that one statement into an input; Enter saves it straight away through `PATCH /brain` (below). There is no page-wide Save button.
- Source labels:
  - `learned` comes from `decision_memory.learned[].source`, or from items added by learning or suggestions;
  - `website`, `you` and `chat`: `brain_versions` stores whole snapshots without saying which section changed. From now on, every save records `sections_changed` on its version entry (`PATCH /brain` knows its section; the other writers diff old vs new by top-level section). Older versions get no label.
  - A label is shown only where it is known.

**Chat:**
- The right column holds the AI Manager chat, the same conversation as `ManagerChatWidget`. It opens with a Brain hint such as "Tell me what changed: a new product, price or launch".
- `BrainConversation.jsx` (the scripted coach) is no longer shown. Its endpoints stay for one release, then are removed.

**Removed from the page:**
- the JSON editor;
- the read-only company and document details, replaced by a link: "Company details for invoices are in Settings › Organisation";
- the static "Used by" card.

**Moved to a small "Learning" settings menu (⋯):** learning frequency, auto-apply and version history.

**Backend changes:**
- **New `PATCH /workspaces/{ws}/brain`** with body `{section, op: "set"|"add"|"update"|"remove", path, value}`.
  - It merges, never replaces.
  - It checks the value against a schema for each section.
  - It refuses with 409 while `brain_status == "building"`.
  - It records a `brain_versions` entry with its source.
- **`PUT /brain`:** add the same building lock and shape check. It is kept for compatibility.
- **`onboarding.starter_brain`:** the top-level keys are right, the **inner** keys are wrong. Write `business_profile.description`/`offers` (not `summary`/`offerings`), `audience.icps[]` (not `audience.primary`), and `goals_constraints.kpis`/`priorities`/`restrictions` (not `monthly_revenue_target`/`constraints`). Add a migration that remaps these inner keys in existing workspaces, without overwriting a value already present under the right key. It must be safe to run twice.
- **`brain_conversation.complete_conversation`:** it already has the building lock and a compare-and-set; only the topic-level `{**brain, **draft}` overwrite needs fixing (merge each topic instead).
- **`manager_page_tools.page_update_business_profile`:** merge lists instead of replacing them.
- **`get_workspace_settings`:** read `company_name` and `tax_number`.

**New Manager tools** in `manager_page_tools.py`, added to the single registry:

| Tool | Does |
|---|---|
| `get_brain` | Reads all sections. |
| `update_brain` | The same operations as `PATCH /brain`, for any section. Replaces `update_business_profile`, which stays as an alias. |
| `retrain_brain_from_website` | Re-reads the website. |
| `restore_brain_version` | Restores a saved version. Needs confirmation. |
| `set_brain_learning` | Sets learning frequency and auto-apply. |
| `list_approvals` | Lists "Needs your OK". |
| `decide_approval` | Approves or dismisses an item. Approve needs confirmation when the item is a strategist insight with a bulk action. |

### 7.5 The Strategist page

`frontend/src/pages/sections/Strategy.jsx` is rebuilt. Route and menu name: **Strategist**. The `brain/strategy` path is kept.

```
┌ Strategist · week of 22 Dec ─────────────────── [Run now] ─────────┐
│ Needs your OK (2) strip                                            │
│ 3-month goals   Leads/month 90 → 200  ▓▓▓░░░░ 45%   [Edit in chat] │
│ Summary: one sentence                                              │
│ This week                                                          │
│ ⚠ 71% of new leads never answered (52 of 73)                       │
│   evidence line · → suggestion      [Apply] [Dismiss]  (12 leads ›)│
│ ⚠ "Diwali offer" ad: 16 of 40 junk   → suggestion       [Noted]    │
│ Numbers ▸ (fold-out: by source/ad, stage days, answer rate, won)   │
│ Earlier reports ▸                                                  │
└────────────────────────────────────────────────────────────────────┘
```

- The 12-question interview, the 12-month cards, "Schedule the plan" and the strategy edit modal are no longer shown. Their endpoints stay for one release.
- **"12 leads ›"** opens the Leads list filtered to `lead_ids`, using a new `ids` filter on the existing list endpoint.
- **Apply:**
  - calls `POST /approvals/strategist_insight/{id}` with `approve`;
  - shows the action's `preview` before confirming;
  - when finished, shows "Applied · Undo" where the tool can be undone: calling settings and playbook scenario changes save the old value on the insight.
- **AI unavailable:** a quiet line, "AI was unavailable, showing rule-based findings only", with the reason, for example "AI key rejected".

**New Manager tools:**

| Tool | Does |
|---|---|
| `get_strategist_report` | Latest report, or one by id. |
| `run_strategist` | Starts a run. |
| `apply_insight` | Runs an insight's action. Uses the same gate as `decide_approval`. |
| `dismiss_insight` | Marks an insight dismissed. |
| `set_strategy_goals` | Sets the 3-month goals. |
| `update_playbook_scenario` | Changes a scenario's objective or talking points. |

### 7.6 Routes (new)

| Route | Does |
|---|---|
| `GET /workspaces/{ws}/strategist` | Latest report, with goals and progress. |
| `GET /workspaces/{ws}/strategist/reports?limit=` | Earlier reports. |
| `POST /workspaces/{ws}/strategist/run` | Starts a run. |
| `POST /workspaces/{ws}/strategist/insights/{id}/{decision}` | `decision` is `apply`, `dismiss` or `noted`. |
| `PUT /workspaces/{ws}/strategist/goals` | Saves goals. |
| `GET /workspaces/{ws}/approvals` | The merged list (7.3). |
| `POST /workspaces/{ws}/approvals/{kind}/{id}` | Approve or dismiss an item. |
| `PATCH /workspaces/{ws}/brain` | Edit one Brain statement (7.4). |

Access: the same owner and admin checks as the current Brain and sales routes. Members can read but not decide.

## 8. Order of work

1. **Fix the Brain bugs and add `PATCH /brain`,** with tests.
2. **Manager tools for the Brain.** Fix `get_workspace_settings`.
3. **The approvals read model and its routes.**
4. **Rebuild the Brain page:** readable view, Manager chat, approvals column.
5. **`strategist_metrics`,** with tests on fake data: stage days, junk by ad, answer rate, stuck groups.
6. **`strategist`:** rule-based insights, the AI step and its checks, storage, triggers, and the run lock.
7. **Strategist Manager tools and `update_playbook_scenario`.** Apply and Undo.
8. **Rebuild the Strategist page.** Strategist insights and goal proposals added to the approvals list. Home count.
9. **`ai_ops.strategy_prompt` reads goals and insights.** Orbit's knowledge gets the latest report.

## 9. Testing

**Backend (pytest with `fake_mongo`):**
- Each metric, including a low sample and archived or test leads being excluded.
- Rule thresholds.
- AI output checks: a made-up number is replaced; an action that isn't allowed is removed.
- A 401 from the AI gives a rule-based report.
- Apply and Undo.
- Approvals merge and routing.
- The `PATCH /brain` operations and the building lock.
- The starter-brain migration is safe to run twice.

**Frontend (craco):**
- The Brain page shows the statements and an inline edit saves.
- The approvals list renders and its actions work.
- The Strategist page shows goals, insights, Apply with preview, Noted, and the AI-unavailable line.

**Manual check on real local data:** run the Strategist on the Arevei workspace, then:
- compare the junk-by-ad and answer-rate numbers with a direct database count;
- confirm that Apply on a calling-settings insight changes Settings › CRM › Calling.

## 10. Left to the builder

- Exact thresholds for the rule-based insights. Start with the values in 7.2 and keep them as constants in one place.
- Exact labels and copy, in plain language, matching the existing UI wording.
- The visual details of the readable Brain view, within the sketch and the existing `sm` styles.
- Whether earlier reports are paged or capped. A cap of 12 is fine.
