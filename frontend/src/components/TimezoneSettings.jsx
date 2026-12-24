import { useState } from "react";
import { getAppTimezone, saveTimezonePreference, systemTimezone, timezonePreference } from "../lib/timezone";
import "../styles/salesmars.css";
import "./SettingsNav.css";

export default function TimezoneSettings() {
  const preference = timezonePreference();
  const [mode, setMode] = useState(preference.mode);
  const [zone, setZone] = useState(preference.zone || systemTimezone());
  const [message, setMessage] = useState("");
  const zones = [...new Set(["UTC", systemTimezone(), zone, ...(Intl.supportedValuesOf?.("timeZone") || ["Asia/Kolkata", "America/New_York", "Europe/London"])])].sort();
  return <section className="st-card" aria-label="Application timezone">
    <h2>Time Zone</h2>
    <p className="st-muted">Used for dates, follow-ups, reminders and AI scheduling. Saved on this device.</p>
    <div className="st-body">
      <label className="sm-field">Timezone mode<select aria-label="Timezone mode" value={mode} onChange={(event) => setMode(event.target.value)} className="sm-input"><option value="automatic">Automatic — use system timezone</option><option value="manual">Manual — choose a timezone</option></select></label>
      {mode === "manual" && <label className="sm-field">Timezone<select aria-label="Application timezone selection" value={zone} onChange={(event) => setZone(event.target.value)} className="sm-input">{zones.map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></label>}
      <p className="st-muted">Current: {getAppTimezone()} · System: {systemTimezone()}</p>
      <div className="st-actions"><button type="button" onClick={() => { try { saveTimezonePreference(mode, mode === "automatic" ? systemTimezone() : zone); setMessage("Timezone applied"); } catch { setMessage("Could not save timezone. Please try again."); } }} className="st-btn" data-kind="primary">Apply timezone</button></div>
      {message && <p role="status" className="st-status">{message}</p>}
    </div>
  </section>;
}
