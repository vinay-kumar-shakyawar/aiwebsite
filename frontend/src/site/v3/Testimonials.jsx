import { useState } from "react";
import { TESTIMONIALS } from "../lib/testimonials";
import { Head } from "./Sections";

const SPOT_MS = 8000;
const who = (t) => t.name || t.role;
const sub = (t) => (t.name ? [t.role, t.company].filter(Boolean).join(", ") : t.company);
const initials = (t) => who(t).split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

function Avatar({ t, size = 44 }) {
  return t.photo
    ? <img src={t.photo} alt="" width={size} height={size} loading="lazy" className="v3-tm-av" />
    : <span className="v3-tm-av" style={{ width: size, height: size }} aria-hidden="true">{initials(t)}</span>;
}

function Stars({ n }) {
  return (<span className="v3-tm-stars" role="img" aria-label={`Rated ${n} out of 5`}>
    {[1, 2, 3, 4, 5].map((i) => <svg key={i} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className={i <= n ? "on" : ""}><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" /></svg>)}
  </span>);
}

/** The quote, word by word; the highlighted phrase in Mars orange. Words animate in on each change. */
function Quote({ t }) {
  const at = t.quote.indexOf(t.highlight);
  const parts = at < 0 ? [[t.quote, false]] : [[t.quote.slice(0, at), false], [t.highlight, true], [t.quote.slice(at + t.highlight.length), false]];
  let w = 0;
  return (<blockquote className="v3-tm-quote">
    {parts.map(([text, hl], p) => (<span key={p} className={hl ? "hl" : undefined}>
      {text.split(/(\s+)/).map((word, i) => (/^\s+$/.test(word) || !word ? word : <span key={i} className="w" style={{ animationDelay: `${Math.min(w++ * 28, 900)}ms` }}>{word}</span>))}
    </span>))}
  </blockquote>);
}

/* 09b TESTIMONIALS: one customer in the spotlight, rotating; every customer listed beside it. */
export function Testimonials() {
  const [open, setOpen] = useState(0);
  const [paused, setPaused] = useState(false);
  const t = TESTIMONIALS[open];
  const next = () => setOpen((i) => (i + 1) % TESTIMONIALS.length);
  return (<section id="customers" aria-labelledby="tmh" className="v3-sec border-t border-site-line">
    <div className="wrap">
      <Head id="tmh" a="Teams that stopped chasing leads." b="In their own words." side={<p className="v3-body">What founders, agencies and sales teams say after handing their first calls to SalesMars.</p>} />
      <div className="v3-tm" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
        <div className="v3-frame v3-tm-spot">
          <div className="v3-inner v3-field">
            <span className="v3-tm-mark" aria-hidden="true">“</span>
            <div key={open} id="tm-panel" role="tabpanel" aria-labelledby={`tm-${open}`} className="v3-tm-body">
              <Stars n={t.stars} />
              <Quote t={t} />
              <div className="v3-tm-who v3-swap">
                <Avatar t={t} size={52} />
                <div><b>{who(t)}</b>{sub(t) && <span>{sub(t)}</span>}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="v3-panel v3-tm-list" role="tablist" aria-label="Customers">
          {TESTIMONIALS.map((x, i) => (<button key={i} type="button" role="tab" id={`tm-${i}`} aria-selected={i === open} aria-controls="tm-panel" onClick={() => setOpen(i)}>
            <Avatar t={x} />
            <span className="txt"><b>{who(x)}</b><span>{sub(x) || `${x.stars} / 5`}</span></span>
            {i === open && <i key={open} className={`bar${paused ? " paused" : ""}`} style={{ animationDuration: `${SPOT_MS}ms` }} onAnimationEnd={next} aria-hidden="true" />}
          </button>))}
        </div>
      </div>
    </div>
  </section>);
}
