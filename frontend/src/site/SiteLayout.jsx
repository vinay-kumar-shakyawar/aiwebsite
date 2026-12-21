import { useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ActivityTracker } from "./components/ActivityTracker";

// Structured data lives in the pre-rendered HTML (scripts/seo-pages.js), one correct set per page.
// A second set here gave every page a duplicate Organization, a $0 product and the home FAQ.

/** Shell for the public SalesMars site (what app/layout.tsx did): theme, scroll handling, activity. */
export default function SiteLayout() {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    document.documentElement.classList.add("site-html");
    return () => document.documentElement.classList.remove("site-html");
  }, []);

  // A new page starts at the top; "/#pricing" opened from another page scrolls once the section has rendered.
  useLayoutEffect(() => {
    if (!hash) { window.scrollTo(0, 0); return undefined; }
    let tries = 0;
    let timer;
    const go = () => {
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (target) target.scrollIntoView();
      else if (tries++ < 20) timer = setTimeout(go, 50);
    };
    go();
    return () => clearTimeout(timer);
  }, [pathname, hash, key]);

  return <div className="site">
    <Outlet />
    <ActivityTracker />
  </div>;
}
