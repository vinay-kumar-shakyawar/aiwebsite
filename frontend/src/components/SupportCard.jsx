import { Mail } from "lucide-react";
import "./SettingsNav.css";

export const SUPPORT_EMAIL = "support@arevei.com";

const onPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** A mail link to support: the mail app on phones, Gmail's compose window on a computer. */
export function supportLink(subject = "SalesMars support") {
  if (onPhone()) return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(subject)}`;
}

/** A card with a mail button to the SalesMars team: Contact Us and Feedback on Settings › Support & Feedback. */
export default function SupportCard({ title = "Contact Us", text = "Questions, set-up help or something not working.", subject, button = "Email Support" }) {
  return <section className="st-card" aria-label={title}><h2>{title}</h2><p className="st-muted">{text}</p>
    <div className="st-contact"><a className="st-btn" data-kind="primary" href={supportLink(subject)} target={onPhone() ? undefined : "_blank"} rel="noreferrer"><Mail size={14} aria-hidden="true" />{button}</a>
      <span className="st-muted">or email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></span></div>
  </section>;
}
