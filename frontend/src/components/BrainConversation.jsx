import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { ContextBar, SuggestionList, documentMessage, useBrainContext } from "./BrainContextTools";
import "../styles/salesmars.css";
import "../pages/sections/Brain.css";

const topics = {
  business_profile: "Tell me your business name, industry, offers, prices and where you operate.",
  organization: "Which public company details should we use: name, website, address, phone and email?",
  brand_identity: "How should your brand sound? Describe its personality, tone and preferred wording.",
  audience: "Who are your ideal customers, and what are their problems, motivations and objections?",
  goals_constraints: "What are your priorities, success measures, limits and rules?",
  decision_memory: "Anything every agent should always remember, do, or avoid?",
};
const OPTIONAL = ["organization", "brand_identity", "decision_memory"];
function describe(value) {
  if (Array.isArray(value)) return value.map(describe).filter(Boolean).join("; ");
  if (value && typeof value === "object") return Object.entries(value).map(([key, item]) => {
    const text = describe(item); return text ? `${key.replaceAll("_", " ")}: ${text}` : "";
  }).filter(Boolean).join("\n");
  return typeof value === "string" ? value : "";
}
const label = (key) => key.replaceAll("_", " ");
// The starter cards: each opens that topic's question.
const STARTS = [["business_profile", "Your business"], ["audience", "Your customers"], ["decision_memory", "Rules to remember"]];
const star = <svg width="72" height="72" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="bc-star" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.85" /><stop offset="1" stopColor="currentColor" stopOpacity="0.25" /></linearGradient></defs>
  <path fill="url(#bc-star)" d="M12 0C12 7 17 12 24 12C17 12 12 17 12 24C12 17 7 12 0 12C7 12 12 7 12 0Z" /></svg>;
const spark = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;

/** The brain coach: only a chat. Teach the brain by answering one question at a time; shown as a section of the Business brain page. */
export default function BrainConversation() {
  const { ws, refresh } = useOutletContext();
  const [conversation, setConversation] = useState(null), [answer, setAnswer] = useState("");
  const [editing, setEditing] = useState(null), [busy, setBusy] = useState("");
  const [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const input = useRef(null), bottom = useRef(null);
  const generation = useRef(0);
  const [notes, setNotes] = useState([]);   // what the AI said about documents uploaded in this visit
  const tools = useBrainContext(ws.id, refresh);
  const base = `/workspaces/${ws.id}/brain`;
  useEffect(() => {
    let live = true;
    generation.current += 1;
    setConversation(null); setAnswer(""); setEditing(null); setError(""); setBusy("");
    api.get(`${base}/conversation`).then(({ data }) => { if (live) setConversation(data); })
      .catch((err) => { if (live) setError(err.response?.status === 404 ? "Deploy the updated backend to enable the Brain conversation, then reload." : formatError(err.response?.data?.detail || "Could not load the conversation.")); });
    return () => { live = false; generation.current += 1; };
  }, [base, retry]);
  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, [conversation?.revision, editing, notes.length]);
  const question = editing ? { field: editing, text: topics[editing], optional: OPTIONAL.includes(editing) } : conversation?.question;
  const send = async (event, value = answer) => {
    event?.preventDefault(); if (!value.trim() || !question || busy) return;
    const version = generation.current;
    setBusy("answer"); setError("");
    try {
      const { data } = await api.post(`${base}/conversation`, { answer: value.trim(), field: question.field, revision: conversation.revision });
      if (version === generation.current) { setConversation(data); setAnswer(""); setEditing(null); }
    } catch (err) { if (version === generation.current) setError(formatError(err.response?.data?.detail || "Your answer could not be saved. Please try again.")); }
    finally { if (version === generation.current) setBusy(""); }
  };
  const finish = async () => {
    setBusy("complete"); setError("");
    try {
      await api.post(`${base}/conversation/complete`, { revision: conversation.revision });
      await refresh(); toast.success("Your Brain is ready");
    } catch (err) { setError(formatError(err.response?.data?.detail || "Your Brain could not be completed. Your conversation is saved.")); }
    finally { setBusy(""); }
  };
  const revise = (key) => { setEditing(key); setAnswer(""); setError(""); setTimeout(() => input.current?.focus(), 0); };
  const draft = conversation?.draft || {};
  const site = conversation?.website;
  const host = String(site?.url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const intro = site?.status === "building" ? `I’m reading ${host || "your website"} now. I’ll fill in what I can from it, then ask only about what’s missing.`
    : site?.filled?.length ? `I read ${host || "your website"} (${site.pages} page${site.pages === 1 ? "" : "s"}) and filled in ${site.filled.length} of ${conversation.total} topics from it. I’ll only ask about what’s still missing. Answer in your own words and say as much as you like: anything extra is kept as context.`
    : "Tell me about your business, brand and customers in your own words. Say as much as you like: anything that doesn’t fit a question is kept as context. You can also upload a document.";
  const fresh = !(conversation?.messages || []).some((message) => message.role === "user") && !notes.length && !editing;

  return <section className="bc-chat" aria-label="The Brain conversation" data-fresh={fresh || undefined}>
    <div className="bc-log" role="log" aria-label="Brain conversation messages" aria-live="polite">
      {fresh ? <div className="bc-hero"><span className="bc-star">{star}</span><h2>Teach Your Brain</h2><p>{intro}</p>
        <div className="bc-starts">{STARTS.map(([field, name], index) => <button key={field} type="button" className="bc-start" disabled={Boolean(busy)} onClick={() => revise(field)}>
          <span>{name}</span><span className="bc-art" aria-hidden="true">{[0, 1, 2, 3].map((row) => <i key={row}><b /><em style={{ width: `${[64, 48, 72, 40][(row + index) % 4]}%` }} /></i>)}</span></button>)}</div></div>
        : <div className="bn-msg"><span>{spark}</span><div>{intro}</div></div>}
      {conversation?.messages?.map((message, index) => <div key={index} className="bn-msg" data-role={message.role === "user" ? "user" : undefined}>{message.role !== "user" && <span>{spark}</span>}<div>{message.content}</div></div>)}
      {!conversation && !error && <p role="status" className="bn-muted">Opening your saved conversation…</p>}
      {notes.map((text, index) => <div key={`doc-${index}`} className="bn-msg"><span>{spark}</span><div>{text}</div></div>)}
      <SuggestionList tools={tools} />
      {question && <div className="bn-msg"><span>{spark}</span><div><b>{question.text}</b>
        {draft[question.field] != null && <small>Current draft: {describe(draft[question.field])}</small>}</div></div>}
      {conversation?.ready && !editing && <div className="bn-msg"><span>{spark}</span><div>Your context is ready. Check what the Brain knows below, then complete your Brain.
        <p style={{ margin: "10px 0 0" }}><button type="button" className="bn-btn" data-kind="primary" disabled={Boolean(busy) || ws.brain_status === "building"} onClick={finish}>
          {busy === "complete" ? "Completing your Brain…" : ws.brain_status === "building" ? "Website training in progress" : "Complete Brain"}</button></p></div></div>}
      <div ref={bottom} /></div>

    <div className="bc-dock">
      {error && <p role="alert" className="sm-alert">{error} <button type="button" className="bn-text" onClick={() => setRetry((value) => value + 1)}>Reload conversation</button></p>}
      {conversation && <details className="bc-known"><summary>What the Brain knows · {conversation.answered} of {conversation.total}</summary>
        <ul className="bn-list bn-brief">{Object.keys(topics).map((key) => <li key={key} data-done={draft[key] != null || undefined}>
          <p><span>{draft[key] != null ? "✓ " : ""}{label(key)}</span><button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} aria-label={`Revise ${label(key)}`} onClick={() => revise(key)}>{draft[key] != null ? "Revise" : "Answer"}</button></p>
          <p>{describe(draft[key]) || "Not provided yet"}</p></li>)}</ul></details>}
      <form onSubmit={send} className="bc-composer">
        <label><span className="sr-only">Your answer</span>
          <textarea id="brain-answer" ref={input} rows={2} value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={Boolean(busy) || !question} maxLength={20000}
            placeholder={question ? "Tell me in your own words. Paste as much as you like…" : "Pick a topic in “What the Brain knows” to add more"}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } }} /></label>
        <div className="bc-composer-row">
          <ContextBar tools={tools} onUploaded={(data) => setNotes((current) => [...current, documentMessage(data)])} />
          {question && !editing && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} onClick={() => send(null, "skip")}>{question.optional ? "Not sure yet, skip" : "Skip for now"}</button>}
          {editing && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} onClick={() => { setEditing(null); setAnswer(""); }}>Cancel</button>}
          <button type="submit" className="bc-send" aria-label={busy === "answer" ? "Polishing…" : "Send"} disabled={Boolean(busy) || !answer.trim() || !question}><ArrowUp size={18} /></button>
        </div></form>
      <p className="bc-foot">Your saved Brain stays active until you complete this draft.</p>
    </div>
  </section>;
}
