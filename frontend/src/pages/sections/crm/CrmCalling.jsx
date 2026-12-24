import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../../../lib/api";
import { Lines } from "../../../components/Skeleton";

const MODES = [
  ["automatic", "Automatic", "Call every new lead after the delay you choose."],
  ["scheduled", "Scheduled", "Queue new leads and call them when calling hours start."],
  ["manual", "Manual", "Only call when someone clicks Call with AI on a lead."],
];
const DELAYS = [[0, "Instant"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"]];
// The break rules in backend/call_retry.py. The defaults match its LADDER_HOURS, BUSY_MINUTES, TECHNICAL_MINUTES and HARD_CAP.
const DEFAULT_GAPS = [0.5, 3, 20, 24, 48];
const GAP_CHOICES = [0.25, 0.5, 1, 2, 3, 4, 6, 12, 20, 24, 36, 48, 72, 96, 120, 168];
const QUICK_CHOICES = [0, 5, 10, 15, 20, 30, 45, 60, 120];
const RULES = [
  "Every try stays inside calling hours; a retry after hours moves to the next morning.",
  "When the maximum is reached, the AI stops, you get a task for the lead, and the lead moves to the stage you chose above.",
];
const ordinal = (n) => ({ 1: "1st", 2: "2nd", 3: "3rd" }[n] || `${n}th`);
/** 0.25 → "15 minutes", 1 → "1 hour", 48 → "48 hours (2 days)". */
export function breakText(hours) {
  if (hours < 1) return `${Math.round(hours * 60)} minutes`;
  const text = `${hours} hour${hours === 1 ? "" : "s"}`;
  return hours >= 48 && hours % 24 === 0 ? `${text} (${hours / 24} days)` : text;
}
const withCurrent = (choices, value) => (choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b));
/** The breaks to save: one for each retry (at least the saved ones), the last one repeated to fill. */
export function gapsToSave(gaps, maxAttempts) {
  const list = gaps.length ? gaps : DEFAULT_GAPS;
  const count = Math.min(10, Math.max(list.length, maxAttempts - 1, 1));
  return Array.from({ length: count }, (_, index) => list[Math.min(index, list.length - 1)]);
}
const FALLBACK_ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];
const failed = (error) => formatError(error.response?.data?.detail || error.message);

/** One line for the Calling button on Leads: "Automatic · Instant", "Scheduled · 09:30", "Manual". */
export function callingSummary(settings) {
  if (!settings?.call_mode) return "";
  if (settings.call_mode === "manual") return "Manual";
  if (settings.call_mode === "scheduled") return `Scheduled · ${settings.calling_window?.start || "09:30"}`;
  const delay = Number(settings.initial_delay_seconds || 0);
  const label = DELAYS.find(([value]) => value === delay)?.[1] || (delay >= 60 ? `${Math.round(delay / 60)} min` : `${delay} s`);
  return `Automatic · ${label === "1 minute" ? "1 min" : label === "5 minutes" ? "5 min" : label === "30 seconds" ? "30 s" : label}`;
}

function zones(current) {
  let list = FALLBACK_ZONES;
  try { if (typeof Intl.supportedValuesOf === "function") list = Intl.supportedValuesOf("timeZone"); } catch { /* older browsers keep the short list */ }
  return current && !list.includes(current) ? [current, ...list] : list;
}

const formOf = (settings) => ({
  call_mode: settings.call_mode || "manual",
  initial_delay_seconds: Number(settings.initial_delay_seconds ?? 300),
  timezone: settings.timezone || "Asia/Kolkata",
  calling_window: { start: settings.calling_window?.start || "09:30", end: settings.calling_window?.end || "19:00" },
  max_attempts: Number(settings.max_attempts || 5),
  callback_hours: settings.callback_hours === "calling_window" ? "calling_window" : "as_asked",
  unreached_stage: settings.unreached_stage || "",
  retry_gaps_hours: (settings.retry_gaps_hours?.length ? settings.retry_gaps_hours : DEFAULT_GAPS).map(Number),
  busy_retry_minutes: Number(settings.busy_retry_minutes ?? 20),
  technical_retry_minutes: Number(settings.technical_retry_minutes ?? 10),
  retry_spread_day_parts: settings.retry_spread_day_parts !== false,
  callback_max_calls: Number(settings.callback_max_calls || 10),
});

export default function CrmCalling({ base }) {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stages, setStages] = useState([]);
  useEffect(() => {
    api.get(`${base}/qualification/profiles`).then(({ data }) => { setSaved(data.calling_settings || {}); setForm(formOf(data.calling_settings || {})); })
      .catch((e) => setError(failed(e)));
    // The pipeline stages, for "when a lead cannot be reached, move it to…".
    api.get(`${base}/settings`).then(({ data }) => setStages((data?.states || []).filter((state) => state.key && state.key !== "new"))).catch(() => setStages([]));
  }, [base]);
  const zoneList = useMemo(() => zones(form?.timezone), [form?.timezone]);
  if (error && !form) return <section className="st-card"><p role="alert" className="sm-alert">{error}</p></section>;
  if (!form) return <section className="st-card" role="status" aria-label="Loading calling settings"><Lines count={6} /></section>;

  const set = (key, value) => setForm({ ...form, [key]: value });
  const setHours = (key, value) => setForm({ ...form, calling_window: { ...form.calling_window, [key]: value } });
  const gaps = form.retry_gaps_hours;
  const gapAt = (index) => gaps[Math.min(index, gaps.length - 1)];
  const setGap = (index, value) => set("retry_gaps_hours", gapsToSave(gaps, index + 2).map((gap, at) => (at === index ? value : gap)));
  const retries = Math.max(0, form.max_attempts - 1);
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(saved));
  const delays = DELAYS.some(([value]) => value === form.initial_delay_seconds) ? DELAYS : [...DELAYS, [form.initial_delay_seconds, `${form.initial_delay_seconds} seconds`]];
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const { data } = await api.put(`${base}/qualification/calling-settings`, { ...form, retry_gaps_hours: gapsToSave(form.retry_gaps_hours, form.max_attempts) });
      setSaved(data); setForm(formOf(data)); toast.success("Calling settings saved");
      window.dispatchEvent(new Event("arevei:calling-changed"));
    } catch (e) { setError(failed(e)); } finally { setBusy(false); }
  };

  return <form className="cs-stack" onSubmit={save} aria-label="Calling settings">
    <section className="st-card">
      <div className="st-head"><h2>New lead calling</h2></div>
      <p className="st-muted">What the AI does when a new lead arrives. This applies to every lead source in this workspace.</p>
      <div className="cs-modes" role="radiogroup" aria-label="New lead calling">{MODES.map(([key, label, text]) =>
        <label key={key} className="cs-mode" data-on={form.call_mode === key || undefined}>
          <input type="radio" className="ld-hidden" name="call-mode" value={key} checked={form.call_mode === key} onChange={() => set("call_mode", key)} />
          <span>{label}</span><span>{text}</span></label>)}</div>
      {form.call_mode === "automatic" && <label className="sm-field cs-narrow">Call after the lead arrives
        <select className="sm-input" aria-label="Call after the lead arrives" value={form.initial_delay_seconds} onChange={(event) => set("initial_delay_seconds", Number(event.target.value))}>
          {delays.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      {form.call_mode === "manual" && <p className="cs-note">Manual stops every call that is waiting to be placed. Retries and callbacks also stop.</p>}
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Calling hours</h2></div>
      <p className="st-muted">The AI calls leads only between these times, in this time zone. First calls and retries wait for these hours. Callbacks the lead asks for follow the choice below.{form.call_mode === "scheduled" ? " In Scheduled mode, queued leads are called when the hours start." : ""}</p>
      <div className="cs-grid">
        <label className="sm-field">From<input className="sm-input" type="time" aria-label="Calls start" value={form.calling_window.start} onChange={(event) => setHours("start", event.target.value)} required /></label>
        <label className="sm-field">To<input className="sm-input" type="time" aria-label="Calls end" value={form.calling_window.end} onChange={(event) => setHours("end", event.target.value)} required /></label>
        <label className="sm-field cs-wide">Time zone<select className="sm-input" aria-label="Time zone" value={form.timezone} onChange={(event) => set("timezone", event.target.value)}>
          {zoneList.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}</select></label>
      </div>
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Retries when a lead does not answer</h2></div>
      <label className="sm-field cs-narrow">Maximum call attempts per lead
        <select className="sm-input" aria-label="Maximum call attempts" value={form.max_attempts} onChange={(event) => set("max_attempts", Number(event.target.value))}>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}{count === 5 ? " (recommended)" : ""}</option>)}</select></label>
      {!saved.max_attempts_set && <p className="cs-note">Retries follow your qualification profile today ({saved.max_attempts || "default"} attempts). Saving here sets one maximum for every profile.</p>}
      <label className="sm-field cs-narrow">When the last try goes unanswered, move the lead to
        <select className="sm-input" aria-label="Stage for leads that cannot be reached" value={form.unreached_stage} onChange={(event) => set("unreached_stage", event.target.value)}>
          <option value="">Keep its stage</option>
          {form.unreached_stage && !stages.some((stage) => stage.key === form.unreached_stage) && <option value={form.unreached_stage}>{form.unreached_stage}</option>}
          {stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select></label>
      <h3 className="cs-h3">Breaks between tries</h3>
      {retries ? <div className="cs-breaks">{Array.from({ length: retries }, (_, index) =>
        <label key={index} className="sm-field">After the {ordinal(index + 1)} unanswered try
          <select className="sm-input" aria-label={`Break after try ${index + 1}`} value={gapAt(index)} onChange={(event) => setGap(index, Number(event.target.value))}>
            {withCurrent(GAP_CHOICES, gapAt(index)).map((hours) => <option key={hours} value={hours}>{breakText(hours)}</option>)}</select></label>)}</div>
        : <p className="st-muted">With one attempt there are no retries.</p>}
      <div className="cs-breaks">
        <label className="sm-field">Busy on the first try, call again after
          <select className="sm-input" aria-label="Quick retry when busy" value={form.busy_retry_minutes} onChange={(event) => set("busy_retry_minutes", Number(event.target.value))}>
            {withCurrent(QUICK_CHOICES, form.busy_retry_minutes).map((minutes) => <option key={minutes} value={minutes}>{minutes ? `${minutes} minutes` : "Use the normal break"}</option>)}</select></label>
        <label className="sm-field">Failed or dropped line on the first try, call again after
          <select className="sm-input" aria-label="Quick retry when the call fails" value={form.technical_retry_minutes} onChange={(event) => set("technical_retry_minutes", Number(event.target.value))}>
            {withCurrent(QUICK_CHOICES, form.technical_retry_minutes).map((minutes) => <option key={minutes} value={minutes}>{minutes ? `${minutes} minutes` : "Use the normal break"}</option>)}</select></label>
      </div>
      <label className="cs-check"><input type="checkbox" aria-label="Move long breaks to another part of the day" checked={form.retry_spread_day_parts} onChange={(event) => set("retry_spread_day_parts", event.target.checked)} />
        <span>Move breaks of 12 hours or more to another part of the day (morning, afternoon, evening). If the lead answered before, that part of the day comes first.</span></label>
      <label className="sm-field cs-narrow">Most calls when the lead asked for a callback
        <select className="sm-input" aria-label="Most calls for a callback" value={form.callback_max_calls} onChange={(event) => set("callback_max_calls", Number(event.target.value))}>
          {Array.from({ length: 20 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}{count === 10 ? " (recommended)" : ""}</option>)}</select></label>
      <p className="st-muted cs-gap">A callback the lead asked for is kept even after the maximum above, up to this many calls.</p>
      <ul className="cs-rules cs-gap">{RULES.map((rule) => <li key={rule}>{rule}</li>)}</ul>
    </section>

    <section className="st-card">
      <div className="st-head"><h2>When a lead asks to be called back</h2></div>
      <p className="st-muted">"Call me at 6" or "call me tomorrow evening" is booked as a call. If the lead gives no time, the call is booked 3 hours later.</p>
      <div className="cs-modes" role="radiogroup" aria-label="Callback time">{[
        ["as_asked", "At the time they asked", "Between 8 AM and 9 PM, even outside your calling hours. Later than that moves to your next calling hours."],
        ["calling_window", "Inside calling hours only", "A time outside your calling hours moves to the next calling hours."]].map(([key, label, text]) =>
        <label key={key} className="cs-mode" data-on={form.callback_hours === key || undefined}>
          <input type="radio" className="ld-hidden" name="callback-hours" value={key} checked={form.callback_hours === key} onChange={() => set("callback_hours", key)} />
          <span>{label}</span><span>{text}</span></label>)}</div>
    </section>

    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cs-save"><span className="st-muted">{dirty ? "You have unsaved changes." : "Saved."}</span>
      <button type="button" className="st-btn" disabled={!dirty || busy} onClick={() => setForm(formOf(saved))}>Discard</button>
      <button type="submit" className="st-btn" data-kind="primary" disabled={!dirty || busy}>{busy ? "Saving…" : "Save calling settings"}</button></div>
  </form>;
}
