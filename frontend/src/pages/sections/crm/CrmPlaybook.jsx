import { useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../../../lib/api";
import { Lines } from "../../../components/Skeleton";

const failed = (error) => formatError(error.response?.data?.detail || error.message);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const KINDS = [["advance", "Move to a stage"], ["stay", "Stay in this stage"], ["lost", "Mark lost"], ["handoff", "Hand to a person"]];
const SITUATIONS = { entered: "Main call", callback: "Callback", no_reply: "No reply", meeting_soon: "Before a meeting", meeting_missed: "Missed meeting", payment_due: "Payment due" };
const blankOutcome = () => ({ key: "", label: "", when: "", kind: "stay", move_to: "", notify: false });

/** The calling playbook: what the one AI salesperson tries to achieve with a lead in each stage, and how a call can end. */
export default function CrmPlaybook({ base }) {
  const url = `${base}/ai-salesperson`;
  const [data, setData] = useState(null);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState("");
  const [reply, setReply] = useState("");
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api.get(url).then(({ data: loaded }) => { setData(loaded); setSaved(loaded.playbook.scenarios); setDraft(loaded.playbook.scenarios); setEnabled(!!loaded.enabled); })
      .catch((e) => setError(failed(e)));
  }, [url]);
  if (error && !draft) return <section className="st-card"><p role="alert" className="sm-alert">{error}</p></section>;
  if (!draft) return <section className="st-card" role="status" aria-label="Loading the calling playbook"><Lines count={6} /></section>;

  const stages = data.stages || [];
  const label = (key) => stages.find((stage) => stage.key === key)?.label || key;
  const dirty = !same(draft, saved);
  const setScenario = (index, patch) => setDraft(draft.map((item, at) => at === index ? { ...item, ...patch } : item));
  const setOutcome = (index, outcomeIndex, patch) => setScenario(index, { outcomes: draft[index].outcomes.map((item, at) => at === outcomeIndex ? { ...item, ...patch } : item) });

  const run = async (name, work) => {
    setWorking(name); setError("");
    try { await work(); } catch (e) { setError(failed(e)); } finally { setWorking(""); }
  };
  const toggle = () => run("switch", async () => {
    const { data: done } = await api.put(`${url}/enabled`, { enabled: !enabled });
    setEnabled(done.enabled); toast.success(done.enabled ? "The AI salesperson is on" : "The AI salesperson is off");
  });
  const draftFromBusiness = () => run("draft", async () => {
    const { data: done } = await api.post(`${url}/playbook/draft`);
    setDraft(done.playbook.scenarios); setReply("Here is a playbook written for your business. Check it, change anything, then save.");
  });
  const ask = (event) => { event.preventDefault(); if (change.trim()) run("chat", async () => {
    const { data: done } = await api.post(`${url}/playbook/chat`, { instruction: change.trim(), playbook: { scenarios: draft } });
    setDraft(done.playbook.scenarios); setReply(done.reply); setChange("");
  }); };
  const save = (event) => { event.preventDefault(); run("save", async () => {
    const { data: done } = await api.put(`${url}/playbook`, { scenarios: draft });
    setSaved(done.playbook.scenarios); setDraft(done.playbook.scenarios); toast.success("Calling playbook saved");
  }); };

  return <form className="cs-stack" onSubmit={save} aria-label="Calling playbook">
    <section className="st-card">
      <div className="st-head"><h2>AI salesperson</h2>
        <label className="ai-check"><input type="checkbox" role="switch" aria-label="AI salesperson on" checked={enabled} disabled={working === "switch"} onChange={toggle} />{enabled ? "On" : "Off"}</label></div>
      <p className="st-muted">{enabled
        ? "Every AI call follows the scenario for the lead's stage below. After the call, the outcome moves the lead on, and qualification calls are scored on your criteria."
        : "Off: AI calls qualify leads as before. Turn it on to let one AI salesperson follow each lead through your stages."}</p>
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Change the playbook</h2>
        <button type="button" className="st-btn" disabled={!!working} onClick={draftFromBusiness}>{working === "draft" ? "Writing…" : "Draft from my business"}</button></div>
      <p className="st-muted">Describe a change, for example "after qualifying, book a site visit instead of a meeting" or "for proposals, remind them about the advance payment".</p>
      {!data.playbook_saved && <p className="cs-note">This is the standard playbook for your stages. Draft one from your business details, or edit it below.</p>}
      {reply && <p className="ai-msg" data-role="assistant" role="status">{reply}</p>}
      <div className="ai-ask">
        <textarea className="sm-input" rows={2} aria-label="Describe a change to the playbook" value={change} onChange={(event) => setChange(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) ask(event); }} />
        <button type="button" className="st-btn" data-kind="primary" disabled={!!working || !change.trim()} onClick={ask}>{working === "chat" ? "Changing…" : "Change"}</button>
      </div>
    </section>

    {draft.map((scenario, index) => <section key={scenario.id || index} className="st-card" aria-label={`Scenario: ${scenario.title}`}>
      <div className="st-head"><h2><span className="cs-tag">{label(scenario.stage)}</span> {scenario.title}</h2>
        <span className="st-muted">{SITUATIONS[scenario.situation] || scenario.situation}{scenario.assess_criteria ? " · scored on your criteria" : ""}</span></div>
      <label className="sm-field">Title<input className="sm-input" aria-label={`Scenario ${index + 1} title`} value={scenario.title} maxLength={120} required onChange={(event) => setScenario(index, { title: event.target.value })} /></label>
      <label className="sm-field">What this call must achieve<textarea className="sm-input" rows={3} aria-label={`Scenario ${index + 1} objective`} value={scenario.objective} maxLength={2000} required onChange={(event) => setScenario(index, { objective: event.target.value })} /></label>
      <label className="sm-field">Points to cover (one per line)<textarea className="sm-input" rows={3} aria-label={`Scenario ${index + 1} talking points`} value={(scenario.talking_points || []).join("\n")}
        onChange={(event) => setScenario(index, { talking_points: event.target.value.split("\n").slice(0, 8) })} /></label>
      {scenario.outputs?.length > 0 && <p className="st-muted cs-gap">Also noted on this call: {scenario.outputs.map((item) => item.label).join(", ")}</p>}
      <h3 className="cs-h3">How the call can end</h3>
      <ul className="ai-list">{scenario.outcomes.map((outcome, outcomeIndex) => <li key={outcomeIndex} className="ai-item">
        <div className="ai-row">
          <label className="sm-field ai-grow">Outcome<input className="sm-input" aria-label={`Scenario ${index + 1} outcome ${outcomeIndex + 1}`} value={outcome.label} maxLength={100} required onChange={(event) => setOutcome(index, outcomeIndex, { label: event.target.value })} /></label>
          <label className="sm-field">Then<select className="sm-input" aria-label={`Scenario ${index + 1} outcome ${outcomeIndex + 1} action`} value={outcome.kind} onChange={(event) => setOutcome(index, outcomeIndex, { kind: event.target.value, move_to: event.target.value === "advance" ? outcome.move_to : "" })}>
            {KINDS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
          {outcome.kind === "advance" && <label className="sm-field">Stage<select className="sm-input" aria-label={`Scenario ${index + 1} outcome ${outcomeIndex + 1} stage`} value={outcome.move_to} required onChange={(event) => setOutcome(index, outcomeIndex, { move_to: event.target.value })}>
            <option value="">Choose…</option>{stages.filter((stage) => stage.key !== "lost").map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select></label>}
        </div>
        <label className="sm-field">When<input className="sm-input" aria-label={`Scenario ${index + 1} outcome ${outcomeIndex + 1} when`} value={outcome.when} maxLength={400} onChange={(event) => setOutcome(index, outcomeIndex, { when: event.target.value })} /></label>
        <div className="ai-row">
          <label className="ai-check"><input type="checkbox" checked={!!outcome.notify || outcome.kind === "handoff"} disabled={outcome.kind === "handoff"} onChange={(event) => setOutcome(index, outcomeIndex, { notify: event.target.checked })} />Create a task for the team</label>
          <button type="button" className="st-btn" disabled={scenario.outcomes.length <= 1} onClick={() => setScenario(index, { outcomes: scenario.outcomes.filter((_, at) => at !== outcomeIndex) })}>Remove</button>
        </div>
      </li>)}</ul>
      <button type="button" className="st-btn cs-gap" disabled={scenario.outcomes.length >= 8} onClick={() => setScenario(index, { outcomes: [...scenario.outcomes, blankOutcome()] })}>Add outcome</button>
    </section>)}

    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cs-save"><span className="st-muted">{dirty ? "You have unsaved changes." : "Saved."}</span>
      <button type="button" className="st-btn" disabled={!dirty || !!working} onClick={() => { setDraft(saved); setReply(""); }}>Discard</button>
      <button type="submit" className="st-btn" data-kind="primary" disabled={!dirty || !!working}>{working === "save" ? "Saving…" : "Save playbook"}</button></div>
  </form>;
}
