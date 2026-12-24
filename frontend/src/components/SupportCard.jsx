import { LifeBuoy, Mail } from "lucide-react";
import "./SupportCard.css";

export const SUPPORT_EMAIL = "support@arevei.com";

const onPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** A mail link to support: the mail app on phones, Gmail's compose window on a computer. */
export function supportLink(subject = "SalesMars support") {
  if (onPhone()) return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(subject)}`;
}

/** A card with a mail button to the SalesMars team: Contact Us and Feedback on Settings › Support & Feedback, and Home. */
export default function SupportCard({ title = "Contact Us", text = "Questions, set-up help or something not working. We reply within one working day.", subject, icon: Icon = LifeBuoy, button = "Email Support" }) {
  return <section className="sp-support" aria-label={title}>
    <span className="sp-support-icon" aria-hidden="true"><Icon size={20} /></span>
    <div className="sp-support-body"><h2>{title}</h2><p>{text}</p>
      <a className="sp-support-mail" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></div>
    <a className="sp-support-btn" href={supportLink(subject)} target={onPhone() ? undefined : "_blank"} rel="noreferrer"><Mail size={15} aria-hidden="true" />{button}</a>
  </section>;
}
