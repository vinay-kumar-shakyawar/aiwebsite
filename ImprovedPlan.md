# Improved plan: one sales process

Agreed on 23 Dec 2026. Approach A: grow the calling playbook into the single sales process that everything follows.

Related:
- what Version 1 holds: [Cversion1.md](Cversion1.md)
- the Phase 1 and 2 design: [docs/ai-salesperson-design.md](docs/ai-salesperson-design.md)

**The order changed after this plan was agreed.** The owner chose to start with:
1. Brain and Strategist
2. the whole app controlled by the AI Manager, including from Claude, ChatGPT or other MCP clients
3. invoice and receipt templates

The steps below still apply. They will be scheduled around that work.

---

## The problem

Several separate parts decide when to call or email a lead. Each has its own hours, limits and off switch:

- **Calling workflow and retries:** gaps fixed at 30 min, 3 h, 20 h, 24 h and 48 h, with 10 calls at most.
- **Callbacks:** the earliest is 5 minutes; with no time given, 3 hours later.
- **Daily AI plan:** rests after 4 contacts and stops after 6.
- **Lead plans:** stop after 6 unanswered calls.
- **Automations:** their own calling hours (10:00–19:00) and limits.
- **Meeting emails and SMS:** no do-not-email check.

Because of this, the owner can't see or control what happens to a lead, can't stop it in one place, and gets emails from places they can't trace.

## The approach: grow the playbook (A)

- `workspaces.playbook` becomes **version 2** and is the one place that decides selling.
  - It keeps its per-stage scenarios: what the AI says and how a call can end.
  - **`rules`** are added: run mode, contact hours, callback minimum, and caps across all channels.
  - Each open stage gets a **mode** (do / ask me first / report only), **cadence steps** (call or email, gap or time of day) and a **give-up rule** (after N tries or N days, move the lead to a chosen stage).
- **One gate.** A new `process.may_contact(lead, channel)` is checked by every call, email, WhatsApp and SMS path: due calls, the daily plan, lead plans, automations and meetings. It looks at:
  - the workspace switch
  - the lead's Stop AI, do-not-call, do-not-email and no-contact flags
  - the contact hours
  - the caps
- **One next step.** `process.next_step(lead, result)` replaces the fixed retry ladder and the callback timing.
- **Placing calls and sending emails doesn't change.** `due_calls` still places calls and `ai_ops.execute_due` still sends emails and tasks. They stop deciding timing themselves.
- **Safe rollout.** A per-workspace flag moves from `legacy` to `shadow` (work out both answers, use the old one, log any difference) to `playbook`. The old settings are written from the playbook, so rolling back is just flipping the flag.
- **History.** Every save is kept in `playbook_versions`, with who changed what and why, and can be undone in one click.
- **Impact preview.** Changes made by chat or by the Strategist show their effect before they apply, for example "affects 42 open leads, 18 calls move earlier".
- **Touches ledger.** One row per call, email or message, saying what was done, at which step, what came of it and under which process version. The leak numbers and the Strategist's evidence come from this.

### Options considered

| Option | Why it wasn't chosen |
|---|---|
| **B. Rebuild with one new scheduler** | It replaces the part that places calls while customers are live, which risks double or missed calls. It would also take 10–12 weeks. |
| **C. A read-only page first, controls later** | Safe, but slow to give control. Its leak page became step 3 of this plan. |

## Steps

| # | Step | What the owner gets | Size |
|---|---|---|---|
| 0 | Commit and deploy Phase 1 and 2, then run a migration that gives every workspace a starting playbook | The base for everything else | 2–3 days |
| 1 | Callbacks work and errors are honest | "Call me after 2 minutes" gets a call in about 2 minutes. It still works when the AI is down (a simple time reader, including Hinglish), and still works in manual calling mode. The earliest callback is 1 minute. Crew chat shows the real error. | 3–4 days |
| 2 | One switch and a real Stop AI | Running / Ask me first / Report only / Paused. Stop AI on a lead stops calls, emails, WhatsApp and SMS from every source. Pausing blocks contact at the gate; it doesn't cancel queued work. | 4–5 days |
| 3 | "How SalesMars sells for you", plus the touches ledger | A plain-English page showing what happens to a lead, with leak numbers per stage | 1 week |
| 4 | The owner sets attempts, gaps and when to give up | A follow-up timeline per stage. The two attempt limits become one. Version history with undo. | 1.5 weeks |
| 5 | Change it by chat, and set up from one prompt | AI Manager tools for the process, a before/after preview, and a new workspace drafted from a single business description | 1.5 weeks |
| 6 | One process, not five engines | Daily plans, lead plans, automations and meeting emails follow the same rules. The daily email becomes "what happened, what's leaking, what I suggest". | 1.5 weeks |
| 7 | Strategist and Brain learn from calls | "Strategist suggests" cards backed by evidence, with Apply or Reject. The Brain picks up new objections and questions from calls. | 1.5 weeks |
| 8 | A clear crew and one voice-agent setup | Each crew agent has only the tools for its job. One Voice agent card ("Create for me" or "Connect mine"). It stays one voice agent, with a different brief for each scenario. | 1 week |

## Things to keep in mind (from the review)

- **Collection name:** the calling settings live in `plivo_workflow_configs`.
- **Callback outputs:** objective_v1 agents already have `callback_requested` and `callback_time`. Older agents (legacy, lead_context_v1, pasted by hand) don't. They need an upgrade banner, or the simple time reader as a fallback.
- **Callbacks in manual mode** are dropped today (`qualification_service.apply`, the `call_mode != "manual"` check).
- **Two attempt limits:** `profile.retry.max_attempts` and the workflow's `max_attempts`. The workflow's value wins only when `max_attempts_set` is true. Merging them has to respect that.
- **Pause today:** `lead.ai_paused` is only checked for automatic calls. Calls from plans and automations ignore it.
- **Meeting messages:** `ai_ops_meetings.send_booking_link` has no do-not-email or no-contact check. The meeting SMS checks only do-not-call.
- **Scheduler timing:** in production, calls are placed on the Lambda schedule (`lambda_handler.run_due_calls`). A 2-minute callback needs that schedule to run every minute, or a one-off delayed trigger.
- **Contact hours:** 08:00–21:00 are the hours calls are *allowed*. Name the setting that way.
- **Stage names** differ by workspace. The give-up rule must point to the workspace's own stage keys.

## Decisions for the owner (ask when each step comes up)

1. **Report only:** should the AI keep retrying and honour callbacks until each lead is qualified once, and then stop? Where do the reviews appear?
2. **A callback outside the allowed hours,** or in manual mode: call at the nearest allowed time, skip and notify, or call anyway?
3. **New workspaces:** start Running from day one, or wait for the owner to press Start?
4. **Strategist changes:** always ask first, or apply timing-only changes within the owner's limits and report afterwards?
5. **Older voice agents:** show an optional upgrade banner, or move them to the new mode on a set date?
6. **Automations the owner has tuned:** move them into the sales process, or leave them running behind the new stop switch?
