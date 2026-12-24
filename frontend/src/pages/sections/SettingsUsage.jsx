import { useCallback, useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { formatError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import SettingsSections, { useSettingsSection } from "../../components/SettingsSections";
import AIUsageDashboard from "../../components/AIUsageDashboard";
import BillingDashboard from "../../components/BillingDashboard";

import { Tiles, Card } from "../../components/Skeleton";
import { cachedGet } from "../../lib/cache";

const longDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

// The bar turns amber from 80%, as in the design, so the owner sees a limit coming.
function Meter({ label, used, limit, text, note }) {
  const share = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return <div><div className="st-meter-top"><span>{label}</span><span><b>{text || used.toLocaleString()}</b>{limit ? <span> of {typeof limit === "number" ? limit.toLocaleString() : limit}</span> : null}</span></div>
    {limit ? <div className="st-track" role="progressbar" aria-label={label} aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} data-over={share >= 80 || undefined}><div style={{ width: `${share}%` }} /></div> : null}
    {note && <p className="st-muted">{note}</p>}</div>;
}

export const USAGE_SECTIONS = [["month", "This Month"], ["ai", "AI Usage"]];

export default function SettingsUsage() {
  const { ws } = useOutletContext();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const { user } = useAuth();
  const load = useCallback(() => cachedGet("/plans", { params: { workspace_id: ws.id } }, setPlan).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  useEffect(() => { load(); }, [load]);
  const section = useSettingsSection(USAGE_SECTIONS);
  const page = (content) => <div className="sm st">
    <SettingsNav ws={ws} current="usage" />
    <SettingsSections ws={ws} path="settings/usage" sections={USAGE_SECTIONS} current={section} label="Usage">{content}</SettingsSections>
  </div>;
  // AI usage loads its own numbers, so it does not wait for the plan.
  if (section === "ai") return page(<section className="st-card" id="ai-usage"><div className="st-head"><h2>AI Usage</h2></div>
    <p className="st-muted">Tokens, calls and cost of every AI process and model.</p>
    <div className="st-usage-detail">{canManage(ws, user) && <BillingDashboard wsId={ws.id} />}<AIUsageDashboard wsId={ws.id} /></div></section>);
  if (!plan) return page(error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading your usage"><Tiles count={3} /><Card height={220} lines={5} /></div>);
  const { current, limits, usage } = plan;
  const paid = current.plan !== "free";
  const credits = plan.ai_credits;
  const creditNote = credits && `${credits.state === "out" ? "All of this month’s credits are used. Your AI keeps working: extra use is not charged yet."
    : credits.state === "low" ? `${credits.percent}% used. Nothing stops when they run out: extra use is not charged yet.`
      : `${credits.left.toLocaleString()} left.`} Resets on ${longDay(credits.resets_on)}.`;
  const leadShare = limits.leads ? Math.round((usage.leads / limits.leads) * 100) : null;

  return page(<section className="st-card"><h2>This Month</h2><p className="st-muted">What this workspace has used against its plan.</p><div className="st-meters">
      <Meter label="Leads" used={usage.leads} limit={limits.leads} note={limits.leads ? `${leadShare}% used. Over the limit you get a ${plan.grace_days}-day grace period.` : "No monthly lead limit."} />
      <Meter label="Team Members" used={usage.team} limit={limits.team} />
      <Meter label="Workspaces" used={usage.workspaces} limit={limits.workspaces} note={limits.workspaces ? null : "Several workspaces are included."} />
      {credits && <Meter label="AI Credits" used={credits.used} limit={credits.limit} note={creditNote} />}
    </div><p className="st-muted" style={{ marginTop: 16 }}>{paid ? "AI calls run on your own voice agent and are billed by your provider." : "Trial AI calls run on the SalesMars voice agent."}</p></section>);
}
