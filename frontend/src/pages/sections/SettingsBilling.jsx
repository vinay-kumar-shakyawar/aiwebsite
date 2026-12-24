import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import { Download, Loader2 } from "lucide-react";
import api, { formatError } from "../../lib/api";
import { money, moneyIn, openBillingPortal } from "../../lib/checkout";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import SettingsSections, { useSettingsSection } from "../../components/SettingsSections";
import { SUPPORT_EMAIL, supportLink } from "../../components/SupportCard";
import { cachedGet } from "../../lib/cache";
import Modal from "../../components/Modal";
import "./SettingsBilling.css";
import { Card } from "../../components/Skeleton";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const longDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");
const countryName = (code) => {
  if (!code) return "—";
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code; } catch { return code; }
};
// Payment status → pill colour. Paid is green, money that did not arrive is red, the rest stays neutral.
const PAYMENT_TONE = { paid: "ok", failed: "error", processing: "warn", cancelled: "muted", refunded: "muted", partly_refunded: "warn" };

const onPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** The plan this workspace is on, with the way to change it. Everyone in the workspace sees it. */
function CurrentPlan({ plan, ws, billingLink }) {
  const { region, current, trial, subscription } = plan;
  const paid = current.plan !== "free";
  const tax = region.tax_rate ? ` + ${region.tax_name}` : "";
  const plansLink = `/app/plans?ws=${ws.id}`;
  return <section className="st-card st-plan" aria-label="Current Plan"><div><p>Current Plan</p>
    <p>{paid ? `${current.name} · ${money(region, current.price)}/month${tax}` : trial && trial.status === "active" ? `Free trial · ${trial.calls_left} of ${trial.calls_total} AI calls left` : "Free"}</p>
    <p>{paid ? `${subscription?.auto_renew ? "Renews" : "Paid until"} ${longDay(current.period_end)} · ${region.name} pricing` : trial && trial.status === "active" ? `${trial.days_left} day${trial.days_left === 1 ? "" : "s"} left, then the Free plan` : "CRM and AI Manager, without AI calls"}</p></div>
    <div className="st-actions"><Link className="st-btn" to={plansLink}>{paid ? "Change Plan" : "See Plans"}</Link>
      {current.plan !== "growth_pro" && <Link className="st-btn" data-kind="primary" to={plansLink}>{paid ? "Upgrade to Growth Pro" : "Choose a Plan"}</Link>}
      {billingLink}</div></section>;
}

/** Extra leads or seats, arranged by the SalesMars team. */
function AddOns({ plan }) {
  const { region, current } = plan;
  const tax = region.tax_rate ? ` + ${region.tax_name}` : "";
  const addons = plan.addons.filter((addon) => addon.plan === current.plan);
  return <section className="st-card" aria-label="More Leads or Team Members"><h2>More Leads or Team Members</h2>
    <p className="st-muted">Need extra leads or seats? We add them for you.</p>
    {addons.length > 0 && <ul className="st-rows st-addons">{addons.map((addon) => <li key={addon.id}><span>{addon.label}</span><span className="st-price">{money(region, addon.price)}<small>/month{tax}</small></span></li>)}</ul>}
    <div className="st-contact"><a className="st-btn" data-kind="primary" href={supportLink("More leads or team members")} target={onPhone() ? undefined : "_blank"} rel="noreferrer">Contact Us</a>
      <span className="st-muted">or email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></span></div></section>;
}

export async function downloadInvoice(paymentId) {
  try {
    const { data } = await api.get(`/plans/invoices/${paymentId}/pdf`, { responseType: "blob" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(data); link.download = `salesmars-invoice-${paymentId}.pdf`; link.click(); URL.revokeObjectURL(link.href);
  } catch { toast.error("The invoice could not be downloaded. Try again in a minute."); }
}

function Subscription({ billing, ws, busy, onCancel, onResume }) {
  const { subscription: sub, granted } = billing;
  const plansLink = `/app/plans?ws=${ws.id}`;
  if (sub) {
    const renewing = sub.auto_renew && !sub.cancel_at_period_end;
    return <section className="st-card sb-sub" aria-label="Subscription">
      <div className="sb-sub-top">
        <div><p className="st-label">Subscription</p><h2>{sub.plan_name}</h2></div>
        <span className="st-pill" data-tone={sub.tone}>{sub.status_text}</span>
      </div>
      <dl className="sb-facts">
        <div><dt>Amount</dt><dd>{sub.amount ? <>{moneyIn(sub.amount.currency, sub.amount.total)}<small> / month{sub.amount.tax ? `, incl. ${moneyIn(sub.amount.currency, sub.amount.tax)} tax` : ""}</small></> : "—"}</dd></div>
        <div><dt>{renewing ? "Next charge" : sub.status === "active" ? "Plan ends" : "Paid until"}</dt><dd>{longDay(sub.period_end) || "—"}</dd></div>
        <div><dt>Started</dt><dd>{longDay(sub.started_at) || "—"}</dd></div>
        {sub.coupon && <div><dt>Coupon</dt><dd>{sub.coupon.code}<small>{sub.coupon.label}{sub.coupon.cycles_left ? ` · ${sub.coupon.cycles_left} more month${sub.coupon.cycles_left === 1 ? "" : "s"}` : ""}</small></dd></div>}
      </dl>
      {sub.cancel_at_period_end && <p className="sb-note">Your subscription is cancelled and will not renew. {sub.plan_name} stays on until {longDay(sub.period_end)}; after that your account moves to the Free plan. Your leads and settings stay.</p>}
      {["on_hold", "past_due", "failed"].includes(sub.status) && <p className="sb-note" data-tone="error">The last payment did not go through. Update your payment method so your plan keeps running.</p>}
      <div className="st-actions">
        <Link className="st-btn" data-kind="primary" to={plansLink}>Change plan</Link>
        {sub.can_manage && <button type="button" className="st-btn" onClick={() => openBillingPortal().catch((e) => toast.error(e.message))}>Update payment method</button>}
        {sub.cancel_at_period_end ? <button type="button" className="st-btn" onClick={onResume} disabled={busy}>{busy ? <><Loader2 size={14} className="sm-spin" />Resuming…</> : "Resume subscription"}</button>
          : sub.status === "active" && <button type="button" className="st-btn sb-quiet" onClick={onCancel} disabled={busy}>Cancel subscription</button>}
      </div>
    </section>;
  }
  if (granted) {
    return <section className="st-card sb-sub" aria-label="Plan">
      <div className="sb-sub-top"><div><p className="st-label">Plan</p><h2>{granted.plan_name}</h2></div><span className="st-pill" data-tone="ok">Active</span></div>
      <p className="st-muted">Set up for you by the SalesMars team{granted.period_end ? `, until ${longDay(granted.period_end)}` : ""}. No card is charged.</p>
      <div className="st-actions" style={{ marginTop: 14 }}><Link className="st-btn" data-kind="primary" to={plansLink}>See plans</Link></div>
    </section>;
  }
  return <section className="st-card sb-sub sb-empty" aria-label="Subscription">
    <p className="st-label">Subscription</p><h2>You’re on the Free Plan</h2>
    <p className="st-muted">Choose Growth or Growth Pro so your AI calls and follows up. Pay by card{billing.billing?.country === "IN" ? " or UPI" : ""}; it renews monthly.</p>
    <div className="st-actions" style={{ marginTop: 14 }}><Link className="st-btn" data-kind="primary" to={plansLink}>Choose a plan</Link></div>
  </section>;
}

export const BILLING_SECTIONS = [["plan", "Plan"], ["history", "Payment History"], ["payment", "Payment Method"], ["addons", "More Leads or Team Members"]];
const MEMBER_SECTIONS = BILLING_SECTIONS.filter(([key]) => ["plan", "addons"].includes(key));

export default function SettingsBilling() {
  const { ws } = useOutletContext();
  const { user } = useAuth();
  const [billing, setBilling] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [plan, setPlan] = useState(null);
  const owner = canManage(ws, user);
  useEffect(() => { cachedGet("/plans", { params: { workspace_id: ws.id } }, setPlan).catch(() => {}); }, [ws.id]);

  const load = useCallback(() => api.get("/plans/billing").then(({ data }) => { setBilling(data); setError(""); })
    .catch((e) => setError(formatError(e.response?.data?.detail || e.message))), []);
  useEffect(() => { if (owner) load(); }, [owner, load]);

  const change = async (action) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/plans/subscription/${action}`, {});
      setBilling(data); setConfirm(false);
      toast.success(action === "cancel" ? "Subscription cancelled. Your plan stays on until the end of the paid month." : "Subscription resumed. It renews every month again.");
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(false); }
  };

  const sections = owner ? BILLING_SECTIONS : MEMBER_SECTIONS;
  const section = useSettingsSection(sections);
  const currentPlan = plan?.current && plan.region && <CurrentPlan plan={plan} ws={ws} />;
  const addOns = plan?.current && Array.isArray(plan.addons) ? <AddOns plan={plan} /> : <div className="sk-stack" role="status" aria-label="Loading add-ons"><Card height={150} lines={3} /></div>;
  const page = (content) => <div className="sm st sb">
    <SettingsNav ws={ws} current="billing" />
    <SettingsSections ws={ws} path="settings/billing" sections={sections} current={section} label="Billing">{content}</SettingsSections>
  </div>;
  if (section === "addons") return page(addOns);
  if (!owner) return page(<>{currentPlan}<section className="st-card"><h2>Payments and Invoices</h2><p className="st-muted">Payments and invoices are managed by the workspace owner.</p></section></>);
  if (!billing) return page(<>{section === "plan" && currentPlan}{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading billing"><Card height={150} lines={3} /><Card height={260} lines={6} /></div>}</>);

  const { payment_method: method, billing: details, payments, subscription } = billing;
  return <>{page(<>
    {section === "plan" && <>{currentPlan}<Subscription billing={billing} ws={ws} busy={busy} onCancel={() => setConfirm(true)} onResume={() => change("resume")} /></>}
    {section === "history" && <section className="st-card" aria-labelledby="sb-history">
          <div className="st-head"><h2 id="sb-history">Payment History</h2>{payments.length > 0 && <span>{payments.length} payment{payments.length === 1 ? "" : "s"}</span>}</div>
          {payments.length === 0 ? <p className="st-muted">No payments yet. Each one appears here with its invoice.</p>
            : <div className="st-scroll"><table className="sb-table">
              <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Method</th><th scope="col" data-num>Amount</th><th scope="col">Status</th><th scope="col"><span className="sb-hidden">Invoice</span></th></tr></thead>
              <tbody>{payments.map((payment) => <tr key={payment.payment_id}>
                <td>{day(payment.date)}</td>
                <td>{payment.description}{payment.error && <small data-tone="error">{payment.error}</small>}</td>
                <td>{payment.method_label || "—"}</td>
                <td data-num>{moneyIn(payment.currency, payment.total)}{payment.tax ? <small>incl. {moneyIn(payment.currency, payment.tax)} tax</small> : null}</td>
                <td><span className="st-pill" data-tone={PAYMENT_TONE[payment.status] || "muted"}>{payment.status_text}</span></td>
                <td>{payment.invoice ? <button type="button" className="sb-link" onClick={() => downloadInvoice(payment.payment_id)} aria-label={`Download invoice for ${payment.description}`}><Download size={14} aria-hidden="true" />Invoice</button> : <span className="st-muted">—</span>}</td>
              </tr>)}</tbody>
            </table></div>}
          <p className="st-muted sb-foot">Invoices are issued by Dodo Payments with your country’s tax{details?.country === "IN" ? " (GST)" : ""}.</p>
        </section>}
    {section === "payment" && <>
        <section className="st-card" aria-labelledby="sb-method"><h2 id="sb-method">Payment Method</h2>
          <p className="st-muted">The card or UPI your plan renews on.</p>
          {method ? <div className="sb-method"><span className="sb-card-mark" aria-hidden="true">{method.kind === "upi" ? "UPI" : (method.brand || "Card").slice(0, 4).toUpperCase()}</span><b>{method.label}</b></div>
            : <p className="st-muted">None yet. It is saved when you pay.</p>}
          {subscription?.can_manage && <button type="button" className="st-btn sb-gap" onClick={() => openBillingPortal().catch((e) => toast.error(e.message))}>Update payment method</button>}
        </section>
        <section className="st-card" aria-labelledby="sb-details"><h2 id="sb-details">Billing Details</h2>
          <dl className="sb-details">
            <div><dt>Name</dt><dd>{details?.name || "—"}</dd></div>
            <div><dt>Email</dt><dd>{details?.email || "—"}</dd></div>
            <div><dt>Country</dt><dd>{countryName(details?.country)}</dd></div>
            {details?.zipcode && <div><dt>Postcode</dt><dd>{details.zipcode}</dd></div>}
          </dl>
          <p className="st-muted sb-gap">{subscription?.can_manage ? "Change them, or add a tax number, in Update payment method." : "Saved from your payment and used on every invoice."}</p>
        </section></>}
  </>)}
    {confirm && subscription && <Modal title="Cancel Your Subscription?" onClose={() => setConfirm(false)} locked={busy}
      footer={<><button type="button" className="st-btn" onClick={() => setConfirm(false)} disabled={busy}>Keep subscription</button>
        <button type="button" className="st-btn" data-kind="primary" onClick={() => change("cancel")} disabled={busy}>{busy ? <><Loader2 size={14} className="sm-spin" />Cancelling…</> : "Cancel subscription"}</button></>}>
      <div className="sb-confirm">
        <p>Your <b>{subscription.plan_name}</b> plan stays on until <b>{longDay(subscription.period_end)}</b>. You will not be charged again.</p>
        <ul><li>After that date your account moves to the Free plan.</li><li>Your leads, pipeline and settings stay.</li><li>AI calls and automated follow-ups stop.</li></ul>
        <p className="st-muted">You can resume the subscription any time before {longDay(subscription.period_end)}.</p>
      </div>
    </Modal>}
  </>;
}
