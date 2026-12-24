import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { currentDevice, enablePush, disablePush } from "../lib/pushNotifications";
import { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./SettingsNav.css";

export default function PushNotificationSettings({ wsId }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setStatus(null);
    setError("");
    const refresh = () => currentDevice(wsId).then((data) => { if (active) setStatus(data); })
      .catch(() => { if (active) setError("Could not check notifications. Try again."); });
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("arevei:push-changed", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); window.removeEventListener("arevei:push-changed", refresh); };
  }, [wsId]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (status?.enabled) await disablePush(wsId);
      else await enablePush(wsId);
      setStatus(await currentDevice(wsId));
    } catch (failure) {
      setError(formatError(failure.response?.data?.detail || failure.message));
    } finally { setBusy(false); }
  }

  return <section aria-labelledby="follow-up-notifications" className="st-card">
    <div className="st-head"><h2 id="follow-up-notifications">Follow-Up Notifications</h2>{status?.enabled && <span className="st-pill" data-tone="ok">On</span>}</div>
    <p className="st-muted">Alerts for your follow-ups in this workspace, even when the app is closed.</p>
    <div className="st-body">
      <p className="st-status" role="status">{!status ? "Checking notification settings…" : !status.supported ? "Install the app on iPhone, or use a supported browser over HTTPS." : !status.configured ? "Server notification setup is pending." : status.enabled ? "Enabled on this device for this workspace." : "Off on this device for this workspace."}</p>
      <div className="st-actions"><button type="button" onClick={toggle} disabled={busy || status?.supported === false || status?.configured === false} className="st-btn" data-kind={status?.enabled ? undefined : "primary"}>{busy && <Loader2 size={14} className="sm-spin" aria-hidden="true" />}{status?.enabled ? "Turn off notifications" : "Enable notifications"}</button></div>
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <p className="st-muted">On iPhone, add SalesMars to your home screen and open it from there first.</p>
    </div>
  </section>;
}
