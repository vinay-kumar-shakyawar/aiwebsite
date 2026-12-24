import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CalendarCheck, FileSpreadsheet, FileUp, Globe, MessageSquare, UserPlus, Webhook } from "lucide-react";
import api from "../../lib/api";
import SettingsNav, { OLD_HASHES } from "../../components/SettingsNav";
import SettingsSections, { useSettingsSection } from "../../components/SettingsSections";
import VoiceChannels from "./SettingsVoice";
import Modal from "../../components/Modal";
import { apiBase } from "../../components/landingForms/InstallPanel";
import { ago } from "./LeadSourceSheet";
import "./LeadSources.css";

import { Tiles, Card } from "../../components/Skeleton";
import { cachedGet } from "../../lib/cache";

// The long set-ups and the two lead dialogs load only when their button is pressed.
const SheetSetup = lazy(() => import("./LeadSourceSheet"));
const FormsSetup = lazy(() => import("./LeadSourceForms"));
const BookingSetup = lazy(() => import("./BookingPages"));
const ChatSetup = lazy(() => import("./WebsiteChatSetup"));
const AddLead = lazy(() => import("./Leads").then((module) => ({ default: module.AddLead })));
const ImportCsv = lazy(() => import("./Leads").then((module) => ({ default: module.ImportCsv })));

export const INTEGRATION_SECTIONS = [["capture", "Lead Capture"], ["custom", "Custom"], ["voice", "Voice & Channels"]];
// Older links such as settings#voice or settings/voice#sms open a Voice & Channels panel.
const VOICE_HASHES = ["voice", "connectors", "sms"];

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const loading = <div className="sk-stack" role="status" aria-label="Loading"><Tiles count={3} height={96} /><Card height={260} lines={6} /></div>;

function Source({ icon: Icon, name, text, facts, pill, tone, action, primary, onAction }) {
  return <li className="ls-src">
    <span className="ls-src-icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="ls-src-main"><p className="ls-src-name">{name}{pill && <span className="st-pill" data-tone={tone || undefined}>{pill}</span>}</p>
      <p>{text}</p>{facts && <p className="ls-src-facts">{facts}</p>}</div>
    <button type="button" className="st-btn" data-kind={primary ? "primary" : undefined} onClick={onAction}>{action}</button>
  </li>;
}

function Copy({ label, value }) {
  const copy = async () => { try { await navigator.clipboard.writeText(value); toast.success(`${label} copied`); } catch { toast.error("Select the text and copy it"); } };
  return <div className="ls-copy"><p>{label}</p><div><code>{value}</code><button type="button" className="st-btn" onClick={copy}>Copy</button></div></div>;
}

/** The address and key your own system posts leads to. Each website form has its own. */
function ApiAccess({ forms, onClose, onForms }) {
  const [id, setId] = useState(forms[0]?.id || "");
  const form = forms.find((item) => item.id === id) || forms[0];
  if (!form) return <Modal title="Send Leads From Your Own System" onClose={onClose}
    footer={<><button type="button" className="st-btn" onClick={onClose}>Close</button><button type="button" className="st-btn" data-kind="primary" onClick={onForms}>Create a form</button></>}>
    <p className="st-muted">The address and key belong to a website form. Create one form first; you do not have to put it on a page.</p></Modal>;
  const url = `${apiBase()}/public/forms/${form.form_key}/submit`;
  const sample = `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"full_name":"Priya Sharma","phone":"9876543210","country_code":"IN","utm_source":"partner"}'`;
  return <Modal title="Send Leads From Your Own System" subtitle="One request per lead, from a CRM, Zapier, Make or your code." size="lg" onClose={onClose}
    footer={<button type="button" className="st-btn" data-kind="primary" onClick={onClose}>Done</button>}>
    {forms.length > 1 && <label className="ls-field">Leads arrive as if from this form
      <select className="sm-input" value={form.id} onChange={(event) => setId(event.target.value)}>{forms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    <p className="st-muted">Leads sent here get the stage, tags, owner and repeat-enquiry rule of “{form.name}”{form.status === "active" ? "." : ". This form is paused, so requests are refused until you switch it on."}</p>
    <Copy label="Address (POST)" value={url} />
    <Copy label="Form key" value={form.form_key} />
    <Copy label="Example request" value={sample} />
    <p className="st-muted">Phone is required. To change the key or limit which websites may send, open the form and use Get code.</p>
  </Modal>;
}

/** Settings › Integrations: lead capture, custom ways to add leads, and voice & channels, one section at a time. */
export default function SettingsSources({ defaultSection }) {
  const { ws } = useOutletContext();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const base = `/app/w/${ws.id}`;
  const [sheet, setSheet] = useState(null);
  const [sheetOn, setSheetOn] = useState(false);
  const [forms, setForms] = useState(null);
  const [booking, setBooking] = useState(null);
  const [chats, setChats] = useState(null);
  const [fields, setFields] = useState(null);
  const formsDirty = useRef(false);
  const open = params.get("source") || "";   // sheet | forms | booking | chat | api | csv | add
  const section = useSettingsSection(INTEGRATION_SECTIONS, VOICE_HASHES.includes(window.location.hash.slice(1)) ? "voice" : defaultSection);

  useEffect(() => { const to = OLD_HASHES[window.location.hash.slice(1)]; if (to) navigate(`${base}/${to}${window.location.hash}`, { replace: true }); }, [base, navigate]);
  const loadSources = useCallback(() => {
    cachedGet(`/google/workspaces/${ws.id}`, undefined, setSheet).catch(() => setSheet({ connected: false }));
    api.get(`/workspaces/${ws.id}/lead-forms`).then(({ data }) => setForms(data.items || [])).catch(() => setForms([]));
    api.get(`/workspaces/${ws.id}/booking-pages`).then(({ data }) => setBooking(data.items || [])).catch(() => setBooking([]));
    api.get(`/workspaces/${ws.id}/website-chat`).then(({ data }) => setChats(data.items || [])).catch(() => setChats([]));
    api.get(`/workspaces/${ws.id}/workflows`).then(({ data }) => setSheetOn((data || []).some((flow) => flow.kind === "ads_to_crm" && flow.status === "published"))).catch(() => {});
  }, [ws.id]);
  useEffect(() => { loadSources(); }, [loadSources]);
  // The add and import dialogs need the workspace's lead fields.
  useEffect(() => {
    if (!["add", "csv"].includes(open) || fields) return;
    api.get(`/workspaces/${ws.id}/crm/settings`).then(({ data }) => setFields(data.fields || [])).catch(() => setFields([]));
  }, [open, fields, ws.id]);

  const show = (key) => setParams(key ? { source: key } : {}, { replace: true });
  const close = () => {
    if (open === "forms" && formsDirty.current && !window.confirm("Close without saving the form?")) return;
    formsDirty.current = false;
    show(""); loadSources();
  };
  const setDirty = useCallback((dirty) => { formsDirty.current = dirty; }, []);

  const bound = Boolean(sheet?.connected && sheet.spreadsheet_id);
  const mapped = Object.values(sheet?.column_map || {}).filter(Boolean).length;
  const liveForms = (forms || []).filter((form) => form.status === "active").length;
  const formLeads = (forms || []).reduce((sum, form) => sum + (form.stats?.leads || 0), 0);
  const lastForm = (forms || []).map((form) => form.stats?.last_submission_at).filter(Boolean).sort().pop();
  // One source, one state: Meta ad leads and any other sheet arrive through the same Google Sheet connection.
  const sheetPill = !sheet ? ["Checking…"] : bound && sheetOn ? ["Connected", "ok"] : bound ? ["Paused", "warn"] : sheet.connected ? ["Sheet not chosen", "warn"] : ["Not connected"];
  const sheetFacts = !sheet ? "" : bound ? [[sheet.spreadsheet_name, sheet.sheet_name].filter(Boolean).join(" › ") || "Sheet connected", sheet.google_email, `${plural(mapped, "field")} mapped`, sheet.last_sheet_import_at ? `last lead ${ago(sheet.last_sheet_import_at)}` : "no lead yet"].filter(Boolean).join(" · ")
    : sheet.connected ? `Google connected as ${sheet.google_email || "your account"} · no sheet chosen yet, so no leads arrive` : "";
  const formsPill = forms === null ? ["Checking…"] : liveForms ? [`${plural(liveForms, "form")} live`, "ok"] : forms.length ? ["No form live", "warn"] : ["Not set up"];
  const formsFacts = forms?.length ? [`${plural(forms.length, "form")}`, `${plural(formLeads, "lead")} received`, lastForm ? `last submission ${ago(lastForm)}` : "no submission yet"].join(" · ") : "";
  const liveBooking = (booking || []).filter((page) => page.status === "active").length;
  const bookings = (booking || []).reduce((sum, page) => sum + (page.stats?.bookings || 0), 0);
  const bookingPill = booking === null ? ["Checking…"] : liveBooking ? [`${plural(liveBooking, "page")} live`, "ok"] : booking.length ? ["Paused", "warn"] : ["Not set up"];
  const liveChats = (chats || []).filter((chat) => chat.status === "active").length;
  const chatLeads = (chats || []).reduce((sum, chat) => sum + (chat.stats?.leads || 0), 0);
  const chatTalks = (chats || []).reduce((sum, chat) => sum + (chat.stats?.conversations || 0), 0);
  const chatPill = chats === null ? ["Checking…"] : liveChats ? ["On", "ok"] : chats.length ? ["Off", "warn"] : ["Not set up"];
  const crmBase = `/workspaces/${ws.id}/crm`;

  return <div className="sm st">
    <SettingsNav ws={ws} current="sources" />
    <SettingsSections ws={ws} path="settings/integrations" sections={INTEGRATION_SECTIONS} current={section} label="Integrations">
        {section === "capture" && <section className="st-card"><div className="st-head"><h2>Lead Capture</h2></div>
          <p className="st-muted ls-lead">Where new leads come in. Switching one off keeps its leads.</p>
          <ul className="ls-srcs" aria-label="Lead capture">
            <Source icon={Globe} name="Website Form" pill={formsPill[0]} tone={formsPill[1]}
              text="A form for your site; each submission becomes a lead."
              facts={formsFacts} action={forms?.length ? "Manage Forms" : "Create Form"} primary={forms !== null && !forms.length} onAction={() => show("forms")} />
            <Source icon={CalendarCheck} name="Meeting Booking" pill={bookingPill[0]} tone={bookingPill[1]}
              text="A booking page; each booking becomes a lead with a meeting."
              facts={booking?.length ? `${plural(booking.length, "booking page")} · ${plural(bookings, "booking")}` : ""} action={booking?.length ? "Manage" : "Create Page"} onAction={() => show("booking")} />
            <Source icon={MessageSquare} name="Website Chat" pill={chatPill[0]} tone={chatPill[1]}
              text="An AI chat on your site that answers, books and saves leads."
              facts={chats?.length ? `${plural(chatTalks, "conversation")} · ${plural(chatLeads, "lead")}` : ""} action={chats?.length ? "Manage" : "Create Chat"} onAction={() => show("chat")} />
            <Source icon={FileSpreadsheet} name="Google Sheet (Meta Lead Ads)" pill={sheetPill[0]} tone={sheetPill[1]}
              text="New rows in a Google Sheet, such as Meta ad leads, become leads."
              facts={sheetFacts} action={bound ? "Manage" : sheet?.connected ? "Choose Sheet" : "Connect"} primary={Boolean(sheet) && !bound} onAction={() => show("sheet")} />
          </ul>
        </section>}
        {section === "custom" && <section className="st-card"><div className="st-head"><h2>Custom</h2></div>
          <p className="st-muted ls-lead">Send or add leads your own way.</p>
          <ul className="ls-srcs" aria-label="Custom">
            <Source icon={Webhook} name="Your Own System (API / Webhook)" pill={forms === null ? "Checking…" : forms.length ? "Ready" : "Needs a form"} tone={forms?.length ? "ok" : undefined}
              text="Post leads from a CRM, Zapier, Make or your code."
              action="Get Address and Key" onAction={() => show("api")} />
            <Source icon={FileUp} name="Import a CSV File" text="Upload a list of leads once." action="Import CSV" onAction={() => show("csv")} />
            <Source icon={UserPlus} name="Add One Lead" text="Type in a single lead." action="Add Lead" onAction={() => show("add")} />
          </ul>
        </section>}
        {section === "voice" && <VoiceChannels />}
    </SettingsSections>

    {open === "sheet" && <Modal title="Google Sheet (Meta Lead Ads)" subtitle="Connect Google, pick a sheet, map its columns." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><SheetSetup /></Suspense></Modal>}
    {open === "forms" && <Modal title="Website Forms" subtitle="Build a form and put it on your page." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><FormsSetup onDirtyChange={setDirty} /></Suspense></Modal>}
    {open === "booking" && <Modal title="Meeting Booking" subtitle="Visitors pick a free time on your site." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><BookingSetup /></Suspense></Modal>}
    {open === "chat" && <Modal title="Website Chat" subtitle="An AI chat answered by your AI crew." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><ChatSetup /></Suspense></Modal>}
    {open === "api" && forms && <ApiAccess forms={forms} onClose={close} onForms={() => show("forms")} />}
    {(open === "csv" || open === "add") && (fields === null ? <Modal title={open === "csv" ? "Import Leads From a CSV File" : "Add Lead"} onClose={close}>{loading}</Modal>
      : <Suspense fallback={null}>{open === "csv"
        ? <ImportCsv base={crmBase} fields={fields} onClose={close} onDone={() => toast.success("Import finished. The leads are on the Leads page.")} />
        : <AddLead base={crmBase} fields={fields} onClose={close} onSaved={() => { toast.success("Lead added", { action: { label: "Open Leads", onClick: () => navigate(`${base}/leads`) } }); close(); }} />}</Suspense>)}
  </div>;
}
