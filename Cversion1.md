# Cversion1: what this version adds

Status on 24 Dec 2026: built, tested and committed locally (`5ed0816`, then `fa96e6a` removing Phase 2), not pushed. It sits on top of `fefa41c` (Rishabh's latest `main`) on branch `ui-layout-and-leads-redesign`.

- **What it is:** Phase 1 of the AI salesperson, plus five smaller changes. Phase 1 is always on.
- **Phase 2 removed:** Phase 2 (playbook, scoring criteria, after-call assessment, objective_v1 agents) was removed on 24 Dec 2026.
- **Next step:** Phase 3 comes only after real calls have been tested.

Longer design notes: [docs/ai-salesperson-design.md](docs/ai-salesperson-design.md).

---

## 1. Phase 1: calls that remember, callbacks that happen

Always on. There are no new screens apart from two settings.

| What | How it works | Where |
|---|---|---|
| **Callbacks get booked** | If the lead says "call me at 6" or "call me tomorrow evening", the time is read from the call and the call is scheduled. The time comes from the agent's `callback_requested`/`callback_time` output, or from the AI reading the transcript. With no time given, the call is booked 3 hours later. The earliest a callback can be is 5 minutes. | `backend/callbacks.py`, `qualification_service.py` (`CALLBACK_RULE`, `apply_callback`) |
| **Callback hours setting** | Set in Settings › CRM › Calling. **As asked** (default) calls at the time the lead asked, between 08:00 and 21:00 local time. **Calling window** always calls within your calling hours. | `plivo_calls.py` (`callback_hours`), `CrmCalling.jsx` |
| **Callbacks beyond the retry limit** | A callback the lead asked for is still placed after the normal retry limit, up to a hard cap. | `call_retry.py` (`HARD_CAP`) |
| **Lead memory** | Built fresh at the start of every call and given to the agent as `lead_context`. It holds the stage, what the lead already told us, the last 3 calls with their outcomes, the latest 4 notes, objections, any booked callback and what is still unknown. The agent stops asking questions that were already answered. | `backend/lead_memory.py` |
| **Answers saved after each call** | Confirmed facts are saved to `communication_summary.answers`. Objections are merged into the existing list. `pending_discussion` lists what is still unknown. | `lead_memory.remembered_answers` |
| **Unreached leads move on** | Settings › CRM › Calling › "Stage for leads that cannot be reached". When the last allowed try goes unanswered, the lead moves to that stage. Empty means the lead stays where it is. | `qualification_service.py`, `CrmCalling.jsx` |
| **Pause AI on a lead** | Once a person takes over a lead, automatic AI calls to it stop (`lead.ai_paused`). | `ai_salesperson.py` (`PUT /leads/{id}/paused`), `plivo_calls.py` |

## 2. Other changes in this version

1. **"Projects" is renamed "Products".** This covers the sidebar, top bar, Home card and buttons, with the intro line "Add the products and services you sell, and link them to your leads." The Type options are Service, Product, Service + Product and Other; Other needs a type name. Real estate workspaces still show "Properties". The URL and existing records are unchanged. Files: `catalog.py`, `ProductsServices.jsx`.
2. **Duplicate workspace copies more.** It now also copies callback hours, the unreached stage and products. Leads are still not copied. File: `workspace_duplicate.py`.
3. **Leads screen restyle.** The colours are calmer: neutral selected row, muted stage text, soft result badges and quieter header buttons. The "item is no longer available" warning no longer shows for an empty link. Files: `Leads.css`, `LeadParts.jsx`.
4. **Form answers.** Lead Details shows every Meta form or Google Sheet answer under its own question. Technical columns, empty cells and duplicates are skipped. Files: `crm.py` (`form_answers`), `LeadTabs.jsx`.
5. **"What happened so far" on AI Insights.** A count of calls and why they didn't connect, a 1–2 line AI summary of each real conversation, and the emails sent. A conversation is a call of at least 15 seconds with real talk. Each summary is written once and saved. Files: `backend/lead_story.py`, `LeadTabs.jsx`.

## 3. What the real test on 23 Dec showed

A test call where the lead said "Can you call me after 2 minutes?" did **not** get a callback. The agent replied "I'll give you a call back in two minutes", but the call was saved as plain "connected" with next step "follow up". There were three reasons:

1. **The Sarvam agent has no callback output.** The agent in use (`ARSakshiSal`, v4) returns about 25 fields, but not `callback_requested` or `callback_time`. Its returned fields also still include sample values from a template ("Ravi Nair", "BrightTech Solutions").
2. **The AI key is rejected.** The Anthropic key in the local `backend/.env` returns 401. Because of this, the backup transcript reader, the call summaries and the lead brief all fail and fall back to empty results. The live app shows "Template plan, AI was unavailable", so its key should be checked too.
3. **The local server doesn't place scheduled calls.** It runs with `DISABLE_BACKGROUND_JOBS=1`, which turns off the loop that places due callbacks and retries (`server.py` `scheduler_loop` → `due_calls.run_due_call`).

Smaller points from the same test:

- The 5-minute minimum turns "2 minutes" into about 5 minutes.
- The agent promises exact times that the system may not keep.

### Fixes proposed (not done yet)

| # | Fix | Who |
|---|---|---|
| A | Put a working Anthropic key in `backend/.env`, and check the live server's key. | Owner |
| B | Add a callback reader that doesn't need the AI, covering English and Hinglish ("after 2 minutes", "baad mein call karna", "5 baje"). Callbacks then still work when the AI is down. | Dev |
| C | Add `callback_requested` and `callback_time` outputs to the Sarvam agent, change its wording to "I'll call you back then", and remove the template sample values. | Dev or owner |
| D | Lower the earliest callback to 2 minutes. | Dev |
| E | Run local testing with background jobs on, limited to one workspace with `BACKGROUND_WORKSPACE_IDS`. | Dev |

## 4. Running it locally

- **Backend:** run from `backend`:
  ```
  ../.venv/Scripts/python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000 --reload
  ```
  Remove `DISABLE_BACKGROUND_JOBS=1`, or set `BACKGROUND_WORKSPACE_IDS`, if you need callbacks and retries to be placed.
- **Frontend:** run from `frontend`: `npm run start` (port 3000).
- **Call results:** Plivo and Sarvam need a public address to send results to. Start ngrok on your own account's fixed address and set `PUBLIC_BASE_URL` in `backend/.env` to it:
  ```
  ngrok http --url=<your-domain>.ngrok-free.dev 8000
  ```
  The old `bookless-triform-lukas` domain belongs to another ngrok account. While ngrok is off, results are lost: the call stays at "started".
- **Tests:**
  - backend: `../.venv/Scripts/python.exe -m pytest -q tests/test_ai_salesperson.py tests/test_lead_story.py tests/test_form_answers.py`
  - frontend: `CI=true npx craco test --watchAll=false src/components src/pages`

## 5. Files

**New:**

- backend: `ai_salesperson.py` (pause AI on a lead), `callbacks.py`, `lead_memory.py`, `lead_story.py`
- tests: `tests/test_ai_salesperson.py`, `test_lead_story.py`, `test_form_answers.py`
- docs: `docs/ai-salesperson-design.md`

**Changed:** 40 files, mainly:

- backend: `plivo_calls.py`, `qualification_service.py`, `qualification_engine.py`, `voice_providers.py`, `crm.py`, `catalog.py`, `workspace_duplicate.py`, `server.py`
- frontend: `LeadTabs.jsx`, `LeadParts.jsx`, `Leads.css`, `CrmCalling.jsx`, `ProductsServices.jsx`

**Do not commit:** the root `env` file (it holds live secrets and is not in `.gitignore`), `ai how.txt` and `current agi.md`.
