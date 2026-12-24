import { useEffect, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import "../pages/sections/crm/CrmSettings.css";

/** The open section, from settings/<page>/<section> in the address; the first (or given) section when none or an unknown one is named. */
export function useSettingsSection(sections, fallback) {
  const { section } = useParams();
  if (sections.some(([key]) => key === section)) return section;
  return sections.some(([key]) => key === fallback) ? fallback : sections[0][0];
}

/** The one layout every Settings tab uses: the sections down the left, the open section's cards on the right. */
export default function SettingsSections({ ws, path, sections, current, label, children }) {
  const nav = useRef(null);
  // On phone the sections are a scrolling chip row: keep the open one in view.
  useEffect(() => { nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [current]);
  return <div className="cs-layout">
    <nav ref={nav} className="cs-nav" aria-label={label}>{sections.map(([key, name]) =>
      <Link key={key} to={`/app/w/${ws.id}/${path}/${key}`} aria-current={key === current ? "page" : undefined}>{name}</Link>)}</nav>
    <div className="cs-main">{children}</div>
  </div>;
}
