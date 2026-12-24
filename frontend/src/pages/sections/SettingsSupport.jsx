import { useOutletContext } from "react-router-dom";
import SettingsNav from "../../components/SettingsNav";
import SettingsSections, { useSettingsSection } from "../../components/SettingsSections";
import SupportCard, { SUPPORT_EMAIL } from "../../components/SupportCard";
import "./SettingsBilling.css";

export const SUPPORT_SECTIONS = [["contact", "Contact Us"], ["feedback", "Feedback"], ["details", "Contact Details"]];

/** Settings › Support & Feedback: how to reach the SalesMars team. */
export default function SettingsSupport() {
  const { ws } = useOutletContext();
  const section = useSettingsSection(SUPPORT_SECTIONS);
  return <div className="sm st">
    <SettingsNav ws={ws} current="support" />
    <SettingsSections ws={ws} path="settings/support" sections={SUPPORT_SECTIONS} current={section} label="Support & Feedback">
      {section === "contact" && <SupportCard text="Questions, set-up help or something not working. We reply within one working day." subject={`SalesMars support · ${ws.name}`} />}
      {section === "feedback" && <SupportCard title="Feedback" text="Ideas, requests or anything we could do better." subject={`SalesMars feedback · ${ws.name}`} button="Send Feedback" />}
      {section === "details" && <section className="st-card"><h2>Contact Details</h2>
        <p className="st-muted">Where to write for each kind of question.</p>
        <dl className="sb-details" style={{ marginTop: 14 }}>
          <div><dt>Support</dt><dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd></div>
          <div><dt>Billing</dt><dd><a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("SalesMars billing")}`}>{SUPPORT_EMAIL}</a></dd></div>
          <div><dt>Feedback</dt><dd><a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("SalesMars feedback")}`}>{SUPPORT_EMAIL}</a></dd></div>
          <div><dt>Reply time</dt><dd>Within one working day</dd></div>
        </dl></section>}
    </SettingsSections>
  </div>;
}
