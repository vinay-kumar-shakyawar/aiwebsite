import { useOutletContext } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import SettingsNav from "../../components/SettingsNav";
import SettingsSections, { useSettingsSection } from "../../components/SettingsSections";
import InstallAppButton from "../../components/InstallAppButton";
import PushNotificationSettings from "../../components/PushNotificationSettings";
import TimezoneSettings from "../../components/TimezoneSettings";

const ROLES = { admin: "Admin", sales_agent: "Sales agent", channel_partner: "Channel partner" };

export const APP_SECTIONS = [["install", "Install on Your Phone"], ["alerts", "Notifications"], ["timezone", "Time Zone"], ["account", "Account"]];

export default function SettingsApp() {
  const { ws } = useOutletContext();
  const { user } = useAuth();
  const section = useSettingsSection(APP_SECTIONS);
  return <div className="sm st">
    <SettingsNav ws={ws} current="app" />
    <SettingsSections ws={ws} path="settings/app" sections={APP_SECTIONS} current={section} label="App & Alerts">
        {section === "install" && <section className="st-card" aria-labelledby="st-install"><h2 id="st-install">Install on Your Phone</h2>
          <p className="st-muted" style={{ marginBottom: 12 }}>Open SalesMars from your home screen like any other app.</p>
          <div className="st-choice" style={{ marginTop: 0 }}>
            <div><p>Android · Chrome</p><ol className="st-steps"><li>Open this site in Chrome on your phone and tap Install app below.</li><li>Confirm Install. If nothing appears, open Chrome’s menu and choose Add to Home screen.</li><li>Open the app from your home screen.</li></ol></div>
            <div><p>iPhone · Safari</p><ol className="st-steps"><li>Open this site in Safari on your iPhone.</li><li>Tap Share, then Add to Home Screen, and tap Add.</li><li>Open the app from your home screen.</li></ol></div>
          </div>
          <div className="st-actions" style={{ marginTop: 14 }}><InstallAppButton className="st-btn" data-kind="primary" /></div>
          <p className="st-muted" style={{ marginTop: 12 }}>Needs an internet connection. May be unavailable in private browsing or in-app browsers.</p></section>}
        {section === "account" && <section className="st-card"><h2>Account</h2><p className="st-muted">Who is signed in.</p>
          <div className="st-info"><div><span>Name</span><b>{user?.name || "Not set"}</b></div><div><span>Email</span><b>{user?.email || "Not available"}</b></div><div><span>Role</span><b>{ROLES[user?.role] || "Owner"}</b></div></div>
          <p className="st-muted" style={{ marginTop: 12 }}>Switch workspaces from the workspace menu and sign out from the account menu.</p></section>}
        {section === "alerts" && <PushNotificationSettings wsId={ws.id} />}
        {section === "timezone" && <TimezoneSettings />}
    </SettingsSections>
  </div>;
}
