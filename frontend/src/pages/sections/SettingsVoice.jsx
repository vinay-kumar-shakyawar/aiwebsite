import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { canManage } from "../../components/SettingsNav";
import VoiceAgentSetup, { useVoiceAgent } from "../../components/VoiceAgentSetup";
import ConnectorsSettings from "../../components/ConnectorsSettings";
import TwilioSmsSettings from "../../components/TwilioSmsSettings";
import VoiceProviders from "../../components/VoiceProviders";
import PlivoAgents from "../../components/PlivoAgents";
import { ModelPicker } from "../../components/ModelPicker";
import Modal from "../../components/Modal";
import { Lines } from "../../components/Skeleton";
import { cachedGet } from "../../lib/cache";

const HASH_PANEL = { voice: "voice", connectors: "channels", sms: "channels" };

/** What the "Active voice agent" card says for the workspace's current agent. */
function activeAgent(state, ws) {
  const { active_type: type, trial, dedicated, profile } = state;
  const name = profile?.business_name || ws.name;
  if (type === "master") {
    const ended = trial?.status === "expired";
    return { title: "SalesMars trial agent", text: ended ? "Trial ended · connect your own voice agent to keep calling" : `Sarvam · calls as ${name} · nothing to set up`,
      pill: ended ? "Trial ended" : trial?.calls_total ? `${trial.calls_left} of ${trial.calls_total} free calls left` : `${trial?.days_left ?? 0} days left`, tone: ended ? "warn" : "amber", pips: !ended && trial?.calls_total ? trial : null };
  }
  if (type) return { title: dedicated?.agent_name || "Your own voice agent", text: [`Calls as ${name}`, dedicated?.calling_number && `from ${dedicated.calling_number}`, "billed by your provider"].filter(Boolean).join(" · "),
    pill: state.calling_enabled ? "Active" : "Paused", tone: state.calling_enabled ? "ok" : "warn" };
  return { title: "No voice agent yet", text: trial?.status === "available" ? `Start with ${trial.calls_total || 5} free AI calls on the SalesMars agent, or connect your own.` : "Connect your own voice agent to call leads.", pill: "Not set up" };
}

/** Settings › Integrations › Voice & Channels: the voice agent, messaging and meetings, and the AI model. */
export default function VoiceChannels() {
  const { ws, setWs } = useOutletContext();
  const { user } = useAuth();
  const owner = canManage(ws, user);
  const [agent, reloadAgent] = useVoiceAgent(ws.id);
  const [channels, setChannels] = useState(null);
  const [sms, setSms] = useState(null);
  const [panel, setPanel] = useState(() => HASH_PANEL[window.location.hash.slice(1)] || "");
  const [preset, setPreset] = useState(""); // which path the voice setup opens on
  const [line, setLine] = useState({ connected: false, caller_phone: "", service_enabled: false });
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    cachedGet(`/workspaces/${ws.id}/connectors`, undefined, setChannels).catch(() => setChannels({}));
    cachedGet(`/workspaces/${ws.id}/crm/sms/config`, undefined, setSms).catch(() => setSms({}));
    api.get(`/ai-manager/voice/workspaces/${ws.id}/connection`).then(({ data }) => { if (data) { setLine((now) => ({ ...now, ...data })); setPhone(data.caller_phone || ""); } }).catch(() => {});
  }, [ws.id]);

  const open = (name) => { setPreset(""); setPanel(name); };
  const close = () => setPanel("");
  const openVoice = (choice) => { setPreset(choice); setPanel("voice"); };
  const saveLine = async (request, message) => {
    setBusy(true);
    try { const { data } = await request(); setLine(data); setPhone(data.caller_phone || ""); toast.success(message); setPanel(""); }
    catch (error) { toast.error(formatError(error.response?.data?.detail || "Could not save this phone")); }
    finally { setBusy(false); }
  };
  const changeModel = async (modelId) => {
    try { const { data } = await api.patch(`/workspaces/${ws.id}`, { model_id: modelId }); setWs(data); toast.success("Model updated"); }
    catch (error) { toast.error(formatError(error.response?.data?.detail || error.message)); }
  };

  const card = agent.loading || agent.error ? null : activeAgent(agent, ws);
  const email = channels?.email;
  const rows = channels && [
    ["Email", email?.sending_from ? `${{ smtp: "Your mail server", gmail: "Google", platform: "SalesMars mail" }[email.mode] || "Email"} · ${email.sending_from}` : "Your Google account or your own mail server", email?.mode && (email.mode !== "platform" || email.platform_ready) ? ["Connected", "ok"] : ["Not set", ""]],
    ["Calendar", channels.calendar?.google ? `Google Calendar${channels.google?.account_email ? ` · ${channels.google.account_email}` : ""}` : "Google Calendar", channels.calendar?.google ? ["Connected", "ok"] : ["Not set", ""]],
    ["Calendly", channels.calendly?.url || "Your booking link", channels.calendly?.connected ? ["Connected", "ok"] : ["Not set", ""]],
    ["SMS", sms?.from_number ? `Twilio · ${sms.from_number}` : "Twilio", sms?.enabled ? ["Connected", "ok"] : ["Not set", ""]],
    ["WhatsApp", "Opens WhatsApp with the message ready: you send it", ["No setup needed", "ok"]],
  ];

  return <div className="st-col" aria-label="Voice & Channels">
    <h2 className="ls-group-head">Voice & Channels</h2>
    <div className="st-col">
        <section className="st-card st-active"><p className="st-label">Active Voice Agent</p>
          {agent.loading ? <div className="sk-stack" role="status" aria-label="Loading your voice agent"><Lines count={4} /></div> : agent.error ? <p role="alert" className="sm-alert">Could not load your voice agent. Reload the page to try again.</p> : <>
            <div className="st-active-row"><div><p>{card.title}</p><p>{card.text}</p></div><span className="st-pill" data-tone={card.tone}>{card.pill}</span></div>
            {card.pips && <div className="st-pips" role="img" aria-label={`${card.pips.calls_used} of ${card.pips.calls_total} calls used`}>{Array.from({ length: card.pips.calls_total }, (_, i) => <span key={i} data-used={i >= card.pips.calls_left || undefined} />)}</div>}
            <div className="st-actions" style={{ marginTop: 14 }}><button type="button" className="st-btn" aria-haspopup="dialog" onClick={() => open("voice")}>{agent.active_type ? "Manage Voice Agent" : "Set Up Voice Agent"}</button></div></>}
        </section>
        <section className="st-card"><h2>Connect Your Own Voice Agent</h2>
          <p className="st-muted">Needed on paid plans; calls are billed by your provider.</p>
          <div className="st-choice">
            <div><p>Sarvam <span className="st-pill" data-tone="amber">Recommended</span></p><p>We build the agent in your Sarvam account for you.</p><button type="button" className="st-btn" data-kind="primary" onClick={() => openVoice("dedicated")}>Connect Sarvam</button></div>
            <div><p>Plivo</p><p>Use your own Plivo AI Studio flow. For advanced setups.</p><button type="button" className="st-btn" aria-haspopup="dialog" onClick={() => open("plivo")}>Connect Plivo</button></div>
          </div></section>
        {owner && <p className="st-muted">Daily AI run and approvals: <Link to={`/app/w/${ws.id}/agents/autonomy`}>AI crew › Autonomy</Link>.</p>}
        <section className="st-card"><div className="st-head"><h2>Messaging & Meetings</h2>{owner && <button type="button" className="sm-link" aria-haspopup="dialog" onClick={() => open("channels")}>Manage</button>}</div>
          {!rows ? <p className="st-muted">Checking your connections…</p> : <ul className="st-rows">{rows.map(([name, text, [pill, tone]]) => <li key={name}><span><b>{name}</b><span>{text}</span></span><span className="st-pill" data-tone={tone || undefined}>{pill}</span></li>)}</ul>}
          {!owner && <p className="st-muted" style={{ marginTop: 12 }}>Only the workspace owner can change these.</p>}</section>
        {/* The AI Manager phone line is a private test: the card exists only where Arevei has switched the line on. */}
        {line.service_enabled && <section className="st-card"><h2>Call Your AI Manager</h2>
          <p className="st-muted">Call the AI Manager for a report. {line.connected ? `Connected to ${ws.name}.` : "Not connected yet."}</p>
          <button type="button" className="st-btn" aria-haspopup="dialog" onClick={() => setPanel("line")}>{line.connected ? "Change number" : "Set up"}</button></section>}
        <section className="st-card"><h2>AI Model</h2><p className="st-muted" style={{ marginBottom: 12 }}>The model behind the AI Manager and qualification.</p>
          <ModelPicker value={ws.model_id} onChange={changeModel} /></section>
    </div>
    {panel === "voice" && <Modal size="full" title={agent.active_type ? "Manage Voice Agent" : "Set Up Voice Agent"} subtitle="The agent that calls your leads." onClose={close}>
      <div id="voice" className="st"><VoiceAgentSetup key={preset} workspaceId={ws.id} onSaved={reloadAgent} initialChoice={preset} /></div></Modal>}
    {panel === "plivo" && owner && <Modal size="full" title="Connect Plivo" subtitle="Credentials, agents and variable mappings." onClose={close}>
      <div id="plivo" className="st st-col"><VoiceProviders workspaceId={ws.id} initialProvider="plivo" />
        <section className="st-card"><h2>Plivo Agents</h2><p className="st-muted">One Plivo AI Studio flow per agent.</p><PlivoAgents base={`/workspaces/${ws.id}/crm`} /></section></div></Modal>}
    {panel === "channels" && owner && <Modal size="full" title="Messaging & Meetings" subtitle="Email, calendar, Calendly and SMS." onClose={close}>
      <div className="st st-col"><section id="connectors" className="st-card"><div className="st-head"><h2>Connectors</h2></div>
        <ConnectorsSettings wsId={ws.id} onOpenVoice={() => openVoice("")} /></section>
        <div id="sms"><TwilioSmsSettings wsId={ws.id} /></div></div></Modal>}
    {panel === "line" && line.service_enabled && <Modal as="form" title="Call Your AI Manager" subtitle="The phone you call from." onClose={close} locked={busy}
      onSubmit={(event) => { event.preventDefault(); saveLine(() => api.put(`/ai-manager/voice/workspaces/${ws.id}/connection`, { caller_phone: phone.trim() }), "Phone connected to this workspace"); }}
      footer={<><button type="button" className="st-btn" onClick={close}>Close</button>
        {line.connected && <button type="button" className="st-btn" disabled={busy} onClick={() => saveLine(() => api.delete(`/ai-manager/voice/workspaces/${ws.id}/connection`), "Phone disconnected from this workspace")}>Disconnect</button>}
        <button type="submit" className="st-btn" data-kind="primary" disabled={busy || !phone.trim()}>{line.connected ? "Update number" : "Connect phone"}</button></>}>
      <label className="sm-field">Your calling phone number<input className="sm-input" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+919876543210" /></label>
      <p className="st-muted">International format, with country code.</p></Modal>}
  </div>;
}
