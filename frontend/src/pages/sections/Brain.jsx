import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useOutletContext, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import BrainConversation from "../../components/BrainConversation";
import { ContextBar, SuggestionList, useBrainContext } from "../../components/BrainContextTools";
import "../../styles/salesmars.css";
import "./Brain.css";
import { cachedGet } from "../../lib/cache";

export const BRAIN_TEMPLATE = {
  business_profile: { company_name: "", industry: "", description: "", offers: [""], pricing_summary: "", locations: [""] },
  organization: { company_name: "", logo_url: "", address: "", phone: "", email: "", website: "", tax_number: "", bank_details: "", authorized_signatory: "",
    receipt_prefix: "", invoice_prefix: "" },
  brand_identity: { voice: "", personality: "", tone_words: [""], approved_wording: [""] },
  audience: { icps: [{ name: "", pains: [""], motivations: [""], objections: [""], buying_triggers: [""] }] },
  goals_constraints: { kpis: [""], priorities: [""], restrictions: [""] },
  decision_memory: { approved: [""], rejected: [""], notes: [""] },
};
const DOCUMENT_FIELDS = [["company_name", "Legal company name"], ["website", "Website"], ["phone", "Phone"], ["email", "Email"], ["tax_number", "Tax number"], ["authorized_signatory", "Authorised signatory"],
  ["receipt_prefix", "Receipt prefix"], ["invoice_prefix", "Invoice prefix"], ["logo_url", "Logo URL"]];
const MEMORY = [["notes", "Remember"], ["approved", "Do"], ["rejected", "Avoid"]];
const ICP_PARTS = [["pains", "PAINS", "pains"], ["motivations", "MOTIVATIONS", "motivations"], ["objections", "OBJECTIONS", "objections"], ["buying_triggers", "BUYING TRIGGERS", "triggers"]];

const clone = (value) => JSON.parse(JSON.stringify(value ?? {}));
function mergeTemplate(template, source) {
  if (Array.isArray(template)) return Array.isArray(source) && source.length ? source.map((item) => mergeTemplate(template[0] ?? "", item)) : typeof source === "string" && source.trim() ? [source] : clone(template);
  if (template && typeof template === "object") {
    const out = {};
    const from = source && typeof source === "object" && !Array.isArray(source) ? source : {};
    for (const [key, value] of Object.entries(template)) out[key] = mergeTemplate(value, from[key]);
    for (const [key, value] of Object.entries(from)) if (!(key in out) && !key.startsWith("_")) out[key] = value;
    return out;
  }
  return source == null ? template : typeof template === "string" && typeof source !== "string" ? (Array.isArray(source) ? source.join(" · ") : String(source)) : source;
}
/** Older brains kept one list of buying triggers for the whole workspace. They move into the first ICP; nothing is dropped. */
export function triggersPerIcp(audience) {
  const old = (Array.isArray(audience?.buying_triggers) ? audience.buying_triggers : []).filter((item) => String(item ?? "").trim());
  if (!audience || !old.length) return audience;
  const rest = { ...audience };
  delete rest.buying_triggers;
  const icps = Array.isArray(audience.icps) && audience.icps.length ? audience.icps : [{ name: "" }];
  const mine = (Array.isArray(icps[0]?.buying_triggers) ? icps[0].buying_triggers : []).filter((item) => String(item ?? "").trim());
  return { ...rest, icps: [{ ...icps[0], buying_triggers: [...mine, ...old.filter((item) => !mine.includes(item))] }, ...icps.slice(1)] };
}
function withOrganizationFallback(brain, websiteUrl = "") {
  const source = brain || {}, profile = source.business_profile || {}, organization = source.organization || {};
  return { ...source, ...(source.audience ? { audience: triggersPerIcp(source.audience) } : {}), organization: { ...organization, company_name: organization.company_name || profile.company_name || "", website: organization.website || source._source_url || websiteUrl || "" } };
}
function stripEmpty(value) {
  const keep = (item) => (Array.isArray(item) ? item.length > 0 : item && typeof item === "object" ? Object.keys(item).length > 0 : String(item ?? "").trim() !== "");
  if (Array.isArray(value)) return value.map(stripEmpty).filter(keep);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, stripEmpty(item)]).filter(([, item]) => keep(item)));
  return typeof value === "string" ? value.trim() : value;
}
const filled = (value) => Object.keys(stripEmpty(value) || {}).length > 0;
const items = (list) => (Array.isArray(list) ? list : []).map((item, index) => [String(item ?? ""), index]).filter(([item]) => item.trim());
const host = (url) => String(url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const shortDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
/** "Tue" for this week, "2 Dec" for anything older. */
const when = (iso) => (!iso ? "" : Date.now() - new Date(iso).getTime() < 6 * 864e5 ? new Date(iso).toLocaleDateString("en-GB", { weekday: "short" }) : shortDay(iso));

function Text({ label, value, onChange, area, type = "text" }) {
  return <label className="bn-field">{label}{area ? <textarea rows={3} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />
    : <input type={type} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />}</label>;
}
/** Several short items edited in one box, as on the design: "A · B · C". A semicolon also starts a new item. */
function Joined({ label, values, onChange }) {
  return <label className="bn-field">{label}<input type="text" title="Separate several items with a semicolon" value={(values || []).join(" · ")}
    onChange={(event) => onChange(event.target.value.split(/\s*[·;]\s*/))} /></label>;
}
function Chips({ label, tone, values, onChange }) {
  const [text, setText] = useState("");
  const add = () => { if (text.trim()) { onChange([...(values || []).filter((item) => String(item ?? "").trim()), text.trim()]); setText(""); } };
  return <div>{tone ? <p className="bn-tag" data-tone={tone}>{label}</p> : <p className="bn-label">{label}</p>}
    <div className="bn-chips">{items(values).map(([item, index]) => <span key={index} className="bn-chip">{item}<button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(values.filter((_, i) => i !== index))}>×</button></span>)}
      <input className="bn-chip-add" aria-label={`Add to ${label.toLowerCase()}`} placeholder="+ Add" value={text} onChange={(event) => setText(event.target.value)} onBlur={add}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} /></div></div>;
}

export default function Brain() {
  const { ws, refresh } = useOutletContext();
  const [params] = useSearchParams();
  const brain = useMemo(() => withOrganizationFallback(ws.brain || {}, ws.website_url), [ws.brain, ws.website_url]);
  const [draft, setDraft] = useState(() => mergeTemplate(BRAIN_TEMPLATE, brain));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [section, setSection] = useState("org");
  const [memo, setMemo] = useState({ kind: "notes", text: "" });
  const [versions, setVersions] = useState(null);
  const tools = useBrainContext(ws.id, refresh);
  const reloadContext = tools.reload;
  const coach = section === "coach";
  const wasCoaching = useRef(false);
  // Back from the Brain chat: show what was added or suggested there.
  useEffect(() => { if (wasCoaching.current && !coach) reloadContext(); wasCoaching.current = coach; }, [coach, reloadContext]);
  useEffect(() => { setDraft(mergeTemplate(BRAIN_TEMPLATE, brain)); setDirty(false); }, [brain]);
  const loadVersions = () => cachedGet(`/workspaces/${ws.id}/brain/versions`, undefined, setVersions).catch(() => setVersions(null));
  useEffect(() => { loadVersions(); }, [ws.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (params.get("tab") === "sales") return <Navigate to="strategy" replace />;
  const base = `/app/w/${ws.id}`;
  const building = ws.brain_status === "building";
  const set = (domain, key, value) => { setDraft((current) => ({ ...current, [domain]: { ...current[domain], [key]: value } })); setDirty(true); };
  const setIcp = (index, key, value) => set("audience", "icps", draft.audience.icps.map((icp, i) => (i === index ? { ...icp, [key]: value } : icp)));
  const put = async (next, message) => {
    setBusy("save");
    try {
      // Details the page does not edit (where the brain was trained from, and when) travel with every save.
      await api.put(`/workspaces/${ws.id}/brain`, { brain: { ...next, ...Object.fromEntries(Object.entries(brain).filter(([key]) => key.startsWith("_"))) } });
      await refresh(); loadVersions(); toast.success(message); return true;
    } catch (e) { toast.error(formatError(e.response?.data?.detail || "The brain could not be saved. Try again.")); return false; }
    finally { setBusy(""); }
  };
  const save = () => put(stripEmpty(draft), "Business brain saved");
  const retrain = async () => {
    setBusy("train");
    try { await api.post(`/workspaces/${ws.id}/rebrain`); await refresh(); toast.success("Reading the website. The business brain updates in about a minute."); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "Re-training could not start.")); }
    finally { setBusy(""); }
  };
  const addMemory = (event) => {
    event.preventDefault();
    if (!memo.text.trim()) return;
    set("decision_memory", memo.kind, [...(draft.decision_memory[memo.kind] || []).filter((item) => String(item ?? "").trim()), memo.text.trim()]);
    setMemo({ ...memo, text: "" });
  };

  const { business_profile: profile, organization, brand_identity: brand, audience, goals_constraints: goals, decision_memory: memory } = draft;
  const icps = audience.icps.map((icp, index) => [icp, index]);
  const memories = MEMORY.flatMap(([kind, label]) => items(memory[kind]).map(([text, index]) => ({ kind, label, text, index })));
  const learned = (Array.isArray(memory.learned) ? memory.learned : []).map((item, index) => [item, index]).filter(([item]) => item && String(item.text || "").trim());
  const mark = (value) => (filled(value) ? ["done", "✓"] : ["add", "Add"]);
  const NAV = [["org", "Organisation", mark(profile)], ["brand", "Brand identity", mark(brand)],
    ["aud", "Audience & ICPs", audience.icps.some(filled) ? ["count", audience.icps.filter(filled).length] : ["add", "Add"]],
    ["goals", "Goals & constraints", mark(goals)], ["mem", "Rules and lessons", memories.length + learned.length ? ["", memories.length + learned.length] : ["add", "Add"]],
    ["extra", "Extra context", ["", ""]],
    ["web", "Website", building ? ["count", "Training"] : ws.brain_status === "error" ? ["add", "Failed"] : (brain._pages_crawled || []).length ? ["done", "✓"] : ["add", "Add"]]];
  const pages = (brain._pages_crawled || []).length;
  const latest = versions?.versions?.[0];
  const source = host(brain._source_url || ws.website_url);

  return <>
    <div className="sm bn">
      <header className="bn-head"><div><p>What the AI knows about your business. Every call, lead plan and sales strategy reads it.</p></div>
        <div className="bn-actions"><Link className="bn-btn" to={`${base}/agents`}>← AI Crew</Link>
          <Link className="bn-btn" to={`${base}/brain/history`}>Version history{latest ? ` (v${latest.number})` : ""}</Link>
          <Link className="bn-btn" data-kind={dirty ? undefined : "primary"} data-update="sales-strategy" to={`${base}/brain/strategy`}>Build sales strategy</Link>
          {dirty && <button type="button" className="bn-btn" data-kind="primary" data-testid="save-brain-form-btn" disabled={busy === "save" || building} onClick={save}>{busy === "save" ? "Saving…" : "Save changes"}</button>}</div></header>
      {building && <p className="bn-note" role="status">The website is being read now. Saving is paused until training finishes, so your edits are not overwritten.</p>}
      {ws.brain_status === "ready" && source && pages === 0 && <p className="bn-note">This brain was saved without reading any website page. Fill it in here, or re-train from the website.</p>}
      <div className="bn-grid">
        <nav aria-label="Brain sections" className="bn-nav">{NAV.map(([id, label, [state, text]]) => <a key={id} href={`#bn-${id}`} aria-current={section === id ? "true" : undefined} onClick={(event) => { event.preventDefault(); setSection(id); }}>{label}<span data-state={state || undefined}>{text}</span></a>)}
          <button type="button" aria-current={coach ? "true" : undefined} onClick={() => setSection("coach")}>Teach by conversation</button></nav>

        <div className="bn-col">
          {coach && <BrainConversation />}
          {section === "org" && <section id="bn-org" className="bn-card" data-testid="brain-domain-business_profile"><div className="bn-card-head"><h2>Organisation</h2></div>
            <div className="bn-g2"><Text label="Company name" value={profile.company_name} onChange={(v) => set("business_profile", "company_name", v)} /><Text label="Industry" value={profile.industry} onChange={(v) => set("business_profile", "industry", v)} /></div>
            <div className="bn-wide"><Text area label="Description" value={profile.description} onChange={(v) => set("business_profile", "description", v)} /></div>
            <div className="bn-g2"><Joined label="Offers" values={profile.offers} onChange={(v) => set("business_profile", "offers", v)} /><Text label="Pricing summary" value={profile.pricing_summary} onChange={(v) => set("business_profile", "pricing_summary", v)} /></div>
            <div className="bn-wide"><Joined label="Locations" values={profile.locations} onChange={(v) => set("business_profile", "locations", v)} /></div>
            <details className="bn-details bn-wide" data-testid="brain-domain-organization"><summary>Company details for receipts and invoices</summary>
              {/* Read-only here: these details have one home, Settings › CRM setup. */}
              <dl className="bn-facts">{[...DOCUMENT_FIELDS, ["address", "Address"], ["bank_details", "Bank details"]].filter(([key]) => String(organization[key] || "").trim()).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{organization[key]}</dd></div>)}</dl>
              <p className="bn-muted">Edit these in <Link to={`${base}/settings/crm/organisation`}>Settings › CRM settings › Organisation details</Link>.</p></details>
          </section>}

          {section === "brand" && <section id="bn-brand" className="bn-card" data-testid="brain-domain-brand_identity"><div className="bn-card-head"><h2>Brand Identity</h2></div>
            <p className="bn-muted">How your business sounds in written content (blogs and posts) and on your website chat.</p>
            <div className="bn-g2"><div className="bn-stack"><Text label="Voice" value={brand.voice} onChange={(v) => set("brand_identity", "voice", v)} />
              <Text label="Personality" value={brand.personality} onChange={(v) => set("brand_identity", "personality", v)} /></div>
              <div className="bn-stack"><Chips label="Tone words" values={brand.tone_words} onChange={(v) => set("brand_identity", "tone_words", v)} />
                <Chips label="Approved wording" values={brand.approved_wording} onChange={(v) => set("brand_identity", "approved_wording", v)} /></div></div></section>}

          {section === "aud" && <section id="bn-aud" className="bn-card" data-testid="brain-domain-audience"><div className="bn-card-head"><h2>Audience &amp; ICPs</h2>
            <button type="button" className="bn-text" onClick={() => set("audience", "icps", [...audience.icps, clone(BRAIN_TEMPLATE.audience.icps[0])])}>+ Add ICP</button></div>
            <div className="bn-g2">{icps.map(([icp, index]) => <article key={index} className="bn-icp"><div className="bn-icp-head">
              <input aria-label="ICP name" placeholder="Name this customer type" value={icp.name ?? ""} onChange={(event) => setIcp(index, "name", event.target.value)} />
              <button type="button" className="bn-text" data-tone="quiet" onClick={() => set("audience", "icps", audience.icps.length > 1 ? audience.icps.filter((_, i) => i !== index) : clone(BRAIN_TEMPLATE.audience.icps))}>Remove</button></div>
              {ICP_PARTS.map(([key, label, tone]) => <Chips key={key} tone={tone} label={label} values={icp[key]} onChange={(v) => setIcp(index, key, v)} />)}</article>)}</div></section>}

          {section === "goals" && <section id="bn-goals" className="bn-card" data-testid="brain-domain-goals_constraints"><div className="bn-card-head"><h2>Goals &amp; Constraints</h2></div>
            <div className="bn-g2"><Joined label="KPIs" values={goals.kpis} onChange={(v) => set("goals_constraints", "kpis", v)} /><Joined label="Priorities" values={goals.priorities} onChange={(v) => set("goals_constraints", "priorities", v)} /></div>
            <div className="bn-wide"><Joined label="Restrictions" values={goals.restrictions} onChange={(v) => set("goals_constraints", "restrictions", v)} /></div></section>}
          {section === "extra" && <section id="bn-extra" className="bn-card" aria-labelledby="bn-extra-title" data-testid="brain-extra-context"><div><h2 id="bn-extra-title">Extra Context</h2>
            <p className="bn-muted" style={{ marginTop: 4 }}>No fixed form: give the AI anything about your business. Upload brochures, price lists or plans, or write notes in your own words. The AI reads them with your Brain and suggests updates you can accept.</p></div>
            <div className="bc-card-bar"><ContextBar tools={tools} /></div>
            <SuggestionList tools={tools} /></section>}
          {section === "web" && <section id="bn-web" className="bn-card"><div className="bn-card-head"><h2>Website</h2></div>
            <p className="bn-eyebrow" data-state={building ? "building" : ws.brain_status === "error" ? "error" : undefined}>{building ? "● TRAINING" : ws.brain_status === "error" ? "TRAINING FAILED" : pages ? "● TRAINED" : "NOT TRAINED FROM A WEBSITE"}</p>
            <p className="bn-strong">{source ? `From ${source}` : "No website yet"}</p>
            <p className="bn-muted" style={{ marginBottom: 12 }}>{building ? "Reading the website now. This takes about a minute." : ws.brain_status === "error" ? (ws.brain_error || "The website could not be read. Edit the brain here, or try again.")
              : `${brain._trained_at ? `Last trained ${shortDay(brain._trained_at)} · ` : ""}${pages} page${pages === 1 ? "" : "s"} read. Your edits here are kept when you re-train.`}</p>
            <div className="bn-actions"><button type="button" className="bn-btn" data-testid="rebrain-btn" disabled={building || busy === "train" || !ws.website_url} onClick={retrain}>Re-train from website</button>
              {(!ws.access_role || ws.access_role === "owner") && <Link className="bn-btn" to={`${base}/settings/workspace/website?edit=website`}>{ws.website_url ? "Edit website" : "Add website"}</Link>}</div></section>}
          {section === "mem" && <section id="bn-mem" className="bn-card" data-testid="brain-domain-decision_memory"><div className="bn-card-head"><h2>Rules and Lessons</h2></div>
            <p className="bn-muted">Every call, lead plan and daily plan reads these: what you want remembered, done or avoided, and lessons learned earlier.</p>
            <ul className="bn-list">{learned.map(([item, index]) => <li key={`learned-${index}`}><p>{item.text}</p><p><span>{[item.source, when(item.at)].filter(Boolean).join(" · ")}</span>
              <button type="button" className="bn-text" data-tone="quiet" aria-label={`Remove ${item.text}`} onClick={() => set("decision_memory", "learned", memory.learned.filter((_, i) => i !== index))}>Remove</button></p></li>)}
              {memories.map((item) => <li key={`${item.kind}-${item.index}`}><p>{item.text}</p><p><span>{item.label}</span>
              <button type="button" className="bn-text" data-tone="quiet" aria-label={`Remove ${item.text}`} onClick={() => set("decision_memory", item.kind, memory[item.kind].filter((_, i) => i !== item.index))}>Remove</button></p></li>)}</ul>
            {!learned.length && !memories.length && <p className="bn-muted" style={{ marginTop: 10 }}>Nothing yet. Add a rule or lesson yourself.</p>}
            <details className="bn-details" style={{ marginTop: 12 }}><summary>Add something yourself</summary>
              <form className="bn-add" style={{ marginTop: 0 }} onSubmit={addMemory}><select aria-label="Kind" value={memo.kind} onChange={(event) => setMemo({ ...memo, kind: event.target.value })}>{MEMORY.map(([kind, label]) => <option key={kind} value={kind}>{`${label}`}</option>)}</select>
                <input aria-label="Add a rule or lesson" placeholder="e.g. Never offer a discount on the first call" value={memo.text} onChange={(event) => setMemo({ ...memo, text: event.target.value })} /><button type="submit" className="bn-btn" disabled={!memo.text.trim()}>Add</button></form></details></section>}
        </div>
      </div>
    </div>
  </>;
}
