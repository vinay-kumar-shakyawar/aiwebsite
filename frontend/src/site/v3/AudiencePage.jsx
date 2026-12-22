import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { ABOUT_PAGE, AUDIENCE_PAGES, CALL_COSTS, CONTACT_PAGE, PRICING_PAGE } from "../lib/pages";
import { COMPANY, TEAM } from "../lib/company";
import { Nav } from "../components/Nav";
import { SetupModal } from "../components/SetupModal";
import { Footer } from "../components/Sections";
import { SignupLink } from "../components/Links";
import { FillImage as Image } from "../components/FillImage";
import { Calculator } from "./Calculator";
import { LiveDemo } from "./LiveDemo";
import { Pricing } from "./Pricing";
import { FaqSection, FinalCta, Head, HowItWorks } from "./Sections";
import "../refined/refined.css";
import "./v3.css";

const Guides = () => <div className="v3-guides" aria-hidden="true"><i /><i /><i /><i /></div>;

function PageHero({ h1, lead, children }) {
  return (<section aria-labelledby="hero" className="v3-hero">
    <div className="wrap">
      <h1 id="hero" className="v3-h1">
        <span className="ln"><span>{h1[0]}</span></span>{" "}
        <span className="ln dim"><span>{h1[1]}</span></span>
      </h1>
      <div className="v3-hero-row v3-fade">
        <p className="v3-lead">{lead}</p>
        <div className="acts">
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <a href="#live-demo" className="v3-btn v3-sec-btn"><span className="v3-live-dot" aria-hidden="true" />Get a demo call now</a>
            <SignupLink plan="free" className="v3-btn v3-pri">Start free: 5 AI calls included</SignupLink>
          </div>
          <p className="text-[14px] text-[var(--v-muted)]">No card needed. Set up in about 5 minutes.</p>
        </div>
      </div>
      {children}
    </div>
  </section>);
}

/** Links to the other audience pages, so each page is reachable from the rest (internal links for search). */
function OtherPages({ current }) {
  return (<nav aria-label="SalesMars for other teams" className="wrap pb-16">
    <p className="v3-label mb-4">SalesMars for other teams</p>
    <ul className="flex flex-wrap gap-2">
      {AUDIENCE_PAGES.filter((p) => p.slug !== current).map((p) => (<li key={p.slug}><a href={`/${p.slug}`} className="v3-btn v3-sec-btn h-11 text-[14px]">{p.nav}</a></li>))}
      {current !== "pricing" && <li><a href="/pricing" className="v3-btn v3-sec-btn h-11 text-[14px]">Pricing</a></li>}
      {current !== "about" && <li><a href="/about" className="v3-btn v3-sec-btn h-11 text-[14px]">About SalesMars</a></li>}
      {current !== "contact" && <li><a href="/contact" className="v3-btn v3-sec-btn h-11 text-[14px]">Contact</a></li>}
    </ul>
  </nav>);
}

/** One landing page per audience or campaign (/agencies, /real-estate, /consultants, /startups, /india). */
export default function AudiencePage({ slug }) {
  const page = AUDIENCE_PAGES.find((p) => p.slug === slug);
  useMeta({ title: page.title, description: page.description, path: `/${slug}` });
  const detected = useMemo(detectCountry, []);
  const country = page.country || detected;
  return (<div className="rf v3">
    <Nav />
    <main>
      <PageHero h1={page.h1} lead={page.lead}>
        <div className="mt-16 grid gap-2 lg:grid-cols-[1fr_1.4fr]">
          <ul className="grid gap-2">
            {page.points.map(([t, d]) => (<li key={t} className="v3-panel px-7 py-6">
              <h2 className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{t}</h2>
              <p className="v3-body mt-1.5">{d}</p>
            </li>))}
          </ul>
          <div className="v3-frame flex min-h-[360px]">
            <div className="v3-inner v3-field flex-1">
              <Guides />
              <div className="v3-photo"><Image src={`/site/industry-${page.image}.webp`} alt={page.imageAlt} fill sizes="(min-width:1024px) 640px, 100vw" className="object-cover" /></div>
            </div>
          </div>
        </div>
      </PageHero>
      <HowItWorks />
      <LiveDemo country={country} />
      <Calculator country={country} />
      <Pricing country={country} />
      <FaqSection />
      <OtherPages current={slug} />
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}

/** /pricing: plans in the visitor's currency, the FAQ and the calculator. */
export function PricingPage() {
  useMeta({ title: PRICING_PAGE.title, description: PRICING_PAGE.description, path: "/pricing" });
  const country = useMemo(detectCountry, []);
  return (<div className="rf v3">
    <Nav />
    <main>
      <PageHero h1={PRICING_PAGE.h1} lead={PRICING_PAGE.lead} />
      <Pricing country={country} />
      <CallCosts />
      <Calculator country={country} />
      <LiveDemo country={country} />
      <FaqSection />
      <OtherPages current="pricing" />
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}

/** What calls cost at the voice providers, with a link to each provider's own price page (audit fix 6). */
export function CallCosts() {
  return (<section aria-labelledby="costh" className="py-20">
    <div className="wrap">
      <Head id="costh" a="What a call costs" b="at the voice providers." side={<p className="v3-body">Paid plans use your own Sarvam and Plivo accounts. They bill you directly at their list prices; SalesMars adds nothing on top.</p>} />
      <ul className="mt-10 grid gap-2 md:grid-cols-3">
        {CALL_COSTS.rows.map(([name, price, text, href]) => (<li key={name} className="v3-panel flex flex-col gap-3 px-7 py-6">
          <h3 className="v3-label">{name}</h3>
          <p className="text-[28px] font-[450] tabular-nums leading-[34px] tracking-[-0.03em]">{price}</p>
          <p className="v3-body flex-1 text-[15px]">{text}</p>
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-[14px] text-site-amber hover:underline">See the provider’s prices</a>
        </li>))}
      </ul>
      <p className="mt-6 text-[14px] leading-6 text-[var(--v-sub)]">{CALL_COSTS.example} Prices checked on {CALL_COSTS.checked}; GST is extra and the providers may change them.</p>
    </div>
  </section>);
}

const tel = (n) => `tel:${n.replace(/\s/g, "")}`;
const A = ({ href, children }) => <a href={href} className="text-site-amber hover:underline">{children}</a>;

/** Phone numbers, emails and addresses, the same on About and Contact (source: arevei.com/contact). */
function contactFacts() {
  return [
    ["Sales and partnerships", <A key="s" href={tel(COMPANY.salesPhone)}>{COMPANY.salesPhone}</A>],
    ["SalesMars support", <span key="p"><A href={tel(COMPANY.phone)}>{COMPANY.phone}</A> · <A href={`mailto:${COMPANY.email}`}>{COMPANY.email}</A></span>],
    ["Marketing and sales email", <A key="m" href={`mailto:${COMPANY.salesEmail}`}>{COMPANY.salesEmail}</A>],
    ["General enquiries", <A key="g" href={`mailto:${COMPANY.generalEmail}`}>{COMPANY.generalEmail}</A>],
    ["Book a meeting", <A key="b" href={COMPANY.meetingUrl}>Pick a time with the team</A>],
    ["Office", COMPANY.operationalAddress],
    ["Registered address", COMPANY.registeredAddress],
    ["Company", `${COMPANY.brand} is made by ${COMPANY.tradeName}, a brand of ${COMPANY.legalName}`],
  ];
}

function Facts({ id, title, facts }) {
  return (<section aria-labelledby={id} className="v3-panel px-7 py-6">
    <h2 id={id} className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{title}</h2>
    <dl className="mt-4 grid gap-4">
      {facts.map(([k, v]) => (<div key={k} className="grid gap-1 border-t border-[var(--v-line)] pt-4 sm:grid-cols-[200px_1fr]">
        <dt className="v3-label">{k}</dt><dd className="text-[15px] leading-6">{v}</dd>
      </div>))}
    </dl>
  </section>);
}

/** The people behind SalesMars (arevei.com/team), with their LinkedIn profiles. */
function Team() {
  return (<section id="team" aria-labelledby="teamh" className="py-20">
    <div className="wrap">
      <Head id="teamh" a="Who builds SalesMars?" b="The Arevei team." side={<p className="v3-body">Real people you can look up. SalesMars is built and supported by the team at Arevei in Greater Noida, India.</p>} />
      <ul className="mt-10 grid gap-2 md:grid-cols-2 lg:grid-cols-3">
        {TEAM.map((m) => (<li key={m.name} className="v3-panel flex flex-col gap-2 px-7 py-6">
          <img src={m.photo} alt={m.name} width="96" height="96" loading="lazy" className="mb-2 h-24 w-24 rounded-full object-cover" />
          <h3 className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{m.name}</h3>
          <p className="v3-label">{m.role}</p>
          <p className="v3-body flex-1 text-[15px]">{m.about}</p>
          {m.linkedin && <a href={m.linkedin} target="_blank" rel="noopener noreferrer" className="text-[14px] text-site-amber hover:underline">LinkedIn profile</a>}
        </li>))}
      </ul>
    </div>
  </section>);
}

/** /about: who makes SalesMars, what it does, the team and how to reach them. */
export function AboutPage() {
  useMeta({ title: ABOUT_PAGE.title, description: ABOUT_PAGE.description, path: "/about" });
  const country = useMemo(detectCountry, []);
  return (<div className="rf v3">
    <Nav />
    <main>
      <PageHero h1={ABOUT_PAGE.h1} lead={ABOUT_PAGE.lead}>
        <div className="mt-16 grid gap-2 lg:grid-cols-[1fr_1fr]">
          <ul className="grid gap-2">
            {ABOUT_PAGE.points.map(([t, d]) => (<li key={t} className="v3-panel px-7 py-6">
              <h2 className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{t}</h2>
              <p className="v3-body mt-1.5">{d}</p>
            </li>))}
          </ul>
          <Facts id="contacth" title="Talk to the team" facts={contactFacts()} />
        </div>
      </PageHero>
      <Team />
      <HowItWorks />
      <LiveDemo country={country} />
      <OtherPages current="about" />
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}

/** /contact: every way to reach the team, the same details as arevei.com/contact. */
export function ContactPage() {
  useMeta({ title: CONTACT_PAGE.title, description: CONTACT_PAGE.description, path: "/contact" });
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(COMPANY.operationalAddress)}`;
  return (<div className="rf v3">
    <Nav />
    <main>
      <PageHero h1={CONTACT_PAGE.h1} lead={CONTACT_PAGE.lead}>
        <div className="mt-16 grid gap-2 lg:grid-cols-[1.4fr_1fr]">
          <Facts id="contacth" title="Phone, email and address" facts={contactFacts()} />
          <section aria-labelledby="visith" className="v3-panel flex flex-col gap-3 px-7 py-6">
            <h2 id="visith" className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">Visit the office</h2>
            <p className="v3-body">{COMPANY.operationalAddress}</p>
            <a href={map} target="_blank" rel="noopener noreferrer" className="text-[14px] text-site-amber hover:underline">Open in Google Maps</a>
            <p className="v3-body mt-4 text-[15px]">Calls are answered on working days. For a faster start, try the product: your first 5 AI calls are free.</p>
            <SignupLink plan="free" className="v3-btn v3-pri mt-2 self-start">Start free</SignupLink>
          </section>
        </div>
      </PageHero>
      <Team />
      <OtherPages current="contact" />
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}
