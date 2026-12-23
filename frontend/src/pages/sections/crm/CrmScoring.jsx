import { useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../../../lib/api";
import { Lines } from "../../../components/Skeleton";

const failed = (error) => formatError(error.response?.data?.detail || error.message);
const blank = () => ({ key: "", label: "", want: "", how: "", weight: 10, must_have: false });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clean = (config) => ({ criteria: config.criteria.map(({ key, label, want, how, weight, must_have }) => ({ key, label, want, how, weight: Number(weight) || 0, must_have: !!must_have })),
  engagement_weight: Number(config.engagement_weight) || 0, thresholds: { qualified: Number(config.thresholds?.qualified) || 70, more_info: Number(config.thresholds?.more_info) || 0 } });

/** Scoring criteria: the owner says who a good lead is (by chat or by hand); every qualification call is scored 0-100 on it. */
export default function CrmScoring({ base }) {
  const url = `${base}/ai-salesperson`;
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [isSaved, setIsSaved] = useState(false);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get(url).then(({ data }) => { const config = clean(data.criteria); setSaved(config); setDraft(config); setIsSaved(!!data.criteria_saved); })
      .catch((e) => setError(failed(e)));
  }, [url]);
  if (error && !draft) return <section className="st-card"><p role="alert" className="sm-alert">{error}</p></section>;
  if (!draft) return <section className="st-card" role="status" aria-label="Loading scoring criteria"><Lines count={6} /></section>;

  const dirty = !same(clean(draft), saved);
  const setItem = (index, key, value) => setDraft({ ...draft, criteria: draft.criteria.map((item, at) => at === index ? { ...item, [key]: value } : item) });
  const total = draft.criteria.reduce((sum, item) => sum + (Number(item.weight) || 0), 0) || 1;
  const pool = 100 - (Number(draft.engagement_weight) || 0);

  const send = async (event) => {
    event.preventDefault();
    const words = text.trim();
    if (!words) return;
    const next = [...messages, { role: "owner", content: words }];
    setMessages(next); setText(""); setThinking(true); setError("");
    try {
      const { data } = await api.post(`${url}/criteria/chat`, { messages: next, draft: clean(draft) });
      setMessages([...next, { role: "assistant", content: data.reply }]);
      setDraft(clean(data.draft));
    } catch (e) { setError(failed(e)); setMessages(messages); setText(words); } finally { setThinking(false); }
  };
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const { data } = await api.put(`${url}/criteria`, clean(draft));
      const config = clean(data.criteria); setSaved(config); setDraft(config); setIsSaved(true); toast.success("Scoring criteria saved");
    } catch (e) { setError(failed(e)); } finally { setBusy(false); }
  };

  return <form className="cs-stack" onSubmit={save} aria-label="Scoring criteria">
    <section className="st-card">
      <div className="st-head"><h2>Who is a good lead?</h2></div>
      <p className="st-muted">Describe your ideal lead in your own words, for example "agency owners, not brand new, able to invest about 50,000".
        The AI turns it into criteria, asks about anything unclear, and finds each one out on calls without asking directly. Nothing changes until you save.</p>
      {!isSaved && <p className="cs-note">You are using the standard criteria. Describe your ideal lead below to make them yours.</p>}
      {messages.length > 0 && <ol className="ai-chat" aria-label="Conversation about your criteria">{messages.map((message, index) =>
        <li key={index} className="ai-msg" data-role={message.role}>{message.content}</li>)}
        {thinking && <li className="ai-msg" data-role="assistant" role="status">Thinking…</li>}</ol>}
      <div className="ai-ask">
        <textarea className="sm-input" rows={2} aria-label="Describe your ideal lead" placeholder={messages.length ? "Answer, or tell the AI what to change" : "Who is a good lead for you, and who is not?"}
          value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) send(event); }} />
        <button type="button" className="st-btn" data-kind="primary" disabled={thinking || !text.trim()} onClick={send}>{thinking ? "Thinking…" : "Send"}</button>
      </div>
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Criteria</h2>
        <button type="button" className="st-btn" disabled={draft.criteria.length >= 10} onClick={() => setDraft({ ...draft, criteria: [...draft.criteria, blank()] })}>Add criterion</button></div>
      <p className="st-muted">Each criterion earns its share of {pool} points when it is met (60% when it is likely). A must-have that is clearly not met means the lead is not a fit.</p>
      <ul className="ai-list">{draft.criteria.map((item, index) =>
        <li key={index} className="ai-item">
          <div className="ai-row">
            <label className="sm-field ai-grow">Name<input className="sm-input" aria-label={`Criterion ${index + 1} name`} value={item.label} maxLength={80} required onChange={(event) => setItem(index, "label", event.target.value)} /></label>
            <label className="sm-field ai-num">Weight<input className="sm-input" type="number" min={0} max={100} aria-label={`Criterion ${index + 1} weight`} value={item.weight} onChange={(event) => setItem(index, "weight", event.target.value)} /></label>
            <span className="ai-points" title="Points this criterion is worth">{Math.round(pool * (Number(item.weight) || 0) / total)} pts</span>
          </div>
          <label className="sm-field">What you are looking for<input className="sm-input" aria-label={`Criterion ${index + 1} looking for`} value={item.want} maxLength={400} onChange={(event) => setItem(index, "want", event.target.value)} /></label>
          <label className="sm-field">How the AI finds out on the call<input className="sm-input" aria-label={`Criterion ${index + 1} how`} value={item.how} maxLength={400} onChange={(event) => setItem(index, "how", event.target.value)} /></label>
          <div className="ai-row">
            <label className="ai-check"><input type="checkbox" checked={item.must_have} onChange={(event) => setItem(index, "must_have", event.target.checked)} />Must-have</label>
            <button type="button" className="st-btn" disabled={draft.criteria.length <= 1} onClick={() => setDraft({ ...draft, criteria: draft.criteria.filter((_, at) => at !== index) })}>Remove</button>
          </div>
        </li>)}</ul>
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Score</h2></div>
      <div className="cs-grid">
        <label className="sm-field">Engagement points<input className="sm-input" type="number" min={0} max={40} aria-label="Engagement points" value={draft.engagement_weight} onChange={(event) => setDraft({ ...draft, engagement_weight: event.target.value })} /></label>
        <label className="sm-field">Qualified from<input className="sm-input" type="number" min={1} max={100} aria-label="Qualified from" value={draft.thresholds.qualified} onChange={(event) => setDraft({ ...draft, thresholds: { ...draft.thresholds, qualified: event.target.value } })} /></label>
        <label className="sm-field">Needs more information from<input className="sm-input" type="number" min={0} max={99} aria-label="Needs more information from" value={draft.thresholds.more_info} onChange={(event) => setDraft({ ...draft, thresholds: { ...draft.thresholds, more_info: event.target.value } })} /></label>
      </div>
      <p className="st-muted cs-gap">Engagement: did the lead pick up, how engaged they were, how long they talked and whether they asked questions.
        Below the "more information" score the lead is not a fit. While most criteria are still unknown, the AI calls again instead of deciding.</p>
    </section>

    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cs-save"><span className="st-muted">{dirty ? "You have unsaved changes." : "Saved."}</span>
      <button type="button" className="st-btn" disabled={!dirty || busy} onClick={() => setDraft(saved)}>Discard</button>
      <button type="submit" className="st-btn" data-kind="primary" disabled={!dirty || busy}>{busy ? "Saving…" : "Save criteria"}</button></div>
  </form>;
}
