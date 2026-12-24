import { useOutletContext } from "react-router-dom";
import { MessageSquareHeart } from "lucide-react";
import SettingsNav from "../../components/SettingsNav";
import SupportCard, { SUPPORT_EMAIL } from "../../components/SupportCard";
import "./SettingsBilling.css";

/** Settings › Support & Feedback: how to reach the SalesMars team. */
export default function SettingsSupport() {
  const { ws } = useOutletContext();
  return <div className="sm st">
    <SettingsNav ws={ws} current="support" />
    <div className="st-col">
      <SupportCard subject={`SalesMars support · ${ws.name}`} />
      <SupportCard title="Feedback" text="Ideas, requests or anything we could do better." subject={`SalesMars feedback · ${ws.name}`} icon={MessageSquareHeart} button="Send Feedback" />
      <section className="st-card"><h2>Contact Details</h2>
        <dl className="sb-details">
          <div><dt>Support</dt><dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd></div>
          <div><dt>Billing</dt><dd><a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("SalesMars billing")}`}>{SUPPORT_EMAIL}</a></dd></div>
          <div><dt>Feedback</dt><dd><a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("SalesMars feedback")}`}>{SUPPORT_EMAIL}</a></dd></div>
          <div><dt>Reply time</dt><dd>Within one working day</dd></div>
        </dl></section>
    </div>
  </div>;
}
