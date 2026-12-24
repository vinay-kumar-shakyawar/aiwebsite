import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsSources from "./SettingsSources";
import api from "../../lib/api";

const mockNavigate = jest.fn();
const WS = { id: "w1", name: "Website leads", website_url: "https://northlight.studio/" };
const SHELL = { plan: { limits: { team: 3 }, usage: { team: 2 } } };
let mockParams = new URLSearchParams();
let mockSection;
jest.mock("react-router-dom", () => {
  const React = require("react");
  return { useParams: () => ({ section: mockSection }), useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: WS, shell: SHELL }),
    useSearchParams: () => { const [value, set] = React.useState(mockParams); return [value, (next) => set(new URLSearchParams(next))]; },
    Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> };
}, { virtual: true });
jest.mock("./LeadSourceSheet", () => ({ __esModule: true, default: () => <div data-testid="sheet-setup" />, ago: () => "" }));
jest.mock("./LeadSourceForms", () => ({ __esModule: true, default: () => <div data-testid="forms-setup" /> }));
jest.mock("./BookingPages", () => ({ __esModule: true, default: () => <div data-testid="booking-setup" /> }));
jest.mock("./WebsiteChatSetup", () => ({ __esModule: true, default: () => <div data-testid="chat-setup" /> }));
jest.mock("./Leads", () => ({ __esModule: true, AddLead: () => null, ImportCsv: () => null }));
jest.mock("../../components/landingForms/InstallPanel", () => ({ __esModule: true, apiBase: () => "https://api.test" }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell", email: "sarah@example.com" } }) }));
jest.mock("./SettingsVoice", () => () => <div data-testid="voice-channels" />);

const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent === text);
let DATA;
const fresh = () => ({
  "/google/workspaces/w1": { connected: true, spreadsheet_id: "s1", spreadsheet_name: "Spring campaign", column_map: { full_name: "Name", phone: "Phone", email: "", city: "City" } },
  "/workspaces/w1/workflows": [{ kind: "ads_to_crm", status: "published" }],
  "/workspaces/w1/booking-pages": { items: [{ id: "b1", name: "Intro call", page_key: "bk_1", status: "active", stats: { bookings: 3 } }] },
  "/workspaces/w1/website-chat": { items: [{ id: "c1", name: "Site chat", widget_key: "wc_1", status: "active", stats: { conversations: 5, leads: 2 } }] },
  "/workspaces/w1/lead-forms": { items: [{ id: "f1", name: "Diwali page", form_key: "key1", status: "active", stats: { leads: 4 } }, { id: "f2", name: "Old page", form_key: "key2", status: "paused", stats: { leads: 0 } }] },
  "/workspaces/w1/crm/sales-team": { items: [{ id: "p1", name: "Ravi Menon", role: "sales_agent", active: true }, { id: "p2", name: "Kavya Iyer", role: "channel_partner", active: true }, { id: "p3", name: "Old Hand", role: "sales_agent", active: false }] },
  "/workspaces/w1/members": { items: [{ id: "m1", sales_person_id: "p1", active: true }], invitations: [{ id: "i1", sales_person_id: "p2" }] },
});
let root, container;
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); await new Promise((done) => setTimeout(done, 0)); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  DATA = fresh(); mockParams = new URLSearchParams();
  api.get.mockImplementation((url) => Promise.resolve({ data: DATA[url] }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); window.location.hash = ""; mockSection = undefined; });

test("Integrations lists lead capture, custom ways to add leads and voice & channels, with real state", async () => {
  await act(async () => root.render(<SettingsSources />));
  await flush();
  expect(container.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Integrations");
  expect([...container.querySelectorAll('[aria-label="Integrations"] a')].map((link) => link.textContent)).toEqual(["Lead Capture", "Custom", "Voice & Channels"]);
  expect([...container.querySelectorAll(".st-card h2")].map((head) => head.textContent)).toEqual(["Lead Capture"]);
  const rows = [...container.querySelectorAll(".ls-src")];
  expect(rows.map((row) => row.querySelector(".ls-src-name").textContent)).toEqual(["Website Form1 form live", "Meeting Booking1 page live", "Website ChatOn", "Google Sheet (Meta Lead Ads)Connected"]);
  expect(rows.map((row) => row.querySelector("button").textContent)).toEqual(["Manage Forms", "Manage", "Manage", "Manage"]);
  expect(rows[0].querySelector(".ls-src-facts").textContent).toBe("2 forms · 4 leads received · no submission yet");
  expect(rows[1].querySelector(".ls-src-facts").textContent).toBe("1 booking page · 3 bookings");
  expect(rows[2].querySelector(".ls-src-facts").textContent).toBe("5 conversations · 2 leads");
  expect(rows[3].querySelector(".ls-src-facts").textContent).toBe("Spring campaign · 3 fields mapped · no lead yet");
  expect(container.querySelector('[data-testid="voice-channels"]')).toBeNull();
  mockSection = "custom"; await act(async () => root.render(<SettingsSources />));
  const custom = [...container.querySelectorAll(".ls-src")];
  expect(custom.map((row) => row.querySelector(".ls-src-name").textContent)).toEqual(["Your Own System (API / Webhook)Ready", "Import a CSV File", "Add One Lead"]);
  expect(custom.map((row) => row.querySelector("button").textContent)).toEqual(["Get Address and Key", "Import CSV", "Add Lead"]);
  mockSection = "voice"; await act(async () => root.render(<SettingsSources />));
  expect(container.querySelector('[data-testid="voice-channels"]')).not.toBeNull();
  expect(container.querySelector(".st-people")).toBeNull();    // Team & Access is on the Workspace tab now
  expect(container.querySelector(".sp-support")).toBeNull();   // Contact Us is on Support & Feedback now
  expect(container.querySelector(".sn-actions a").getAttribute("href")).toContain("mailto:");
});

test("a sheet that is chosen but switched off shows as paused; nothing connected says so", async () => {
  DATA["/workspaces/w1/workflows"] = [];
  await act(async () => root.render(<SettingsSources />));
  await flush();
  expect(container.querySelectorAll(".ls-src")[3].querySelector(".st-pill").textContent).toBe("Paused");
  DATA["/google/workspaces/w1"] = { connected: false };
  DATA["/workspaces/w1/lead-forms"] = { items: [] };
  DATA["/workspaces/w1/booking-pages"] = { items: [] };
  DATA["/workspaces/w1/website-chat"] = { items: [] };
  act(() => root.unmount()); root = createRoot(container);
  await act(async () => root.render(<SettingsSources />));
  await flush();
  const rows = [...container.querySelectorAll(".ls-src")];
  expect(rows.map((row) => row.querySelector(".st-pill").textContent)).toEqual(["Not set up", "Not set up", "Not set up", "Not connected"]);
  expect(rows.slice(0, 3).map((row) => row.querySelector("button").textContent)).toEqual(["Create Form", "Create Page", "Create Chat"]);
  mockSection = "custom"; await act(async () => root.render(<SettingsSources />));
  expect(container.querySelector(".ls-src .st-pill").textContent).toBe("Needs a form");
});

test("each action opens in a dialog on the same page", async () => {
  mockSection = "custom";
  await act(async () => root.render(<SettingsSources />));
  await flush();
  await act(async () => button("Get Address and Key").click());
  let dialog = document.querySelector('[role="dialog"]');
  expect(dialog.getAttribute("aria-label")).toBe("Send Leads From Your Own System");
  expect(dialog.textContent).toContain("/public/forms/key1/submit");
  expect([...dialog.querySelectorAll("option")].map((option) => option.textContent)).toEqual(["Diwali page", "Old page"]);
  await act(async () => dialog.querySelector(".md-close").click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  mockSection = "capture"; await act(async () => root.render(<SettingsSources />));
  await act(async () => button("Manage").click());
  await flush();
  dialog = document.querySelector('[role="dialog"]');
  expect(dialog.getAttribute("aria-label")).toBe("Meeting Booking");
  expect(dialog.querySelector('[data-testid="booking-setup"]')).not.toBeNull();
  await act(async () => dialog.querySelector(".md-close").click());
  await act(async () => container.querySelectorAll(".ls-src")[2].querySelector("button").click());
  await flush();
  dialog = document.querySelector('[role="dialog"]');
  expect(dialog.getAttribute("aria-label")).toBe("Website Chat");
  expect(dialog.querySelector('[data-testid="chat-setup"]')).not.toBeNull();
  await act(async () => dialog.querySelector(".md-close").click());
  await act(async () => container.querySelectorAll(".ls-src")[3].querySelector("button").click());
  await flush();
  dialog = document.querySelector('[role="dialog"]');
  expect(dialog.getAttribute("aria-label")).toBe("Google Sheet (Meta Lead Ads)");
  expect(dialog.querySelector('[data-testid="sheet-setup"]')).not.toBeNull();
});

test("an old address with ?source=forms opens the forms dialog", async () => {
  mockParams = new URLSearchParams("source=forms");
  await act(async () => root.render(<SettingsSources />));
  await flush();
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.getAttribute("aria-label")).toBe("Website Forms");
  expect(dialog.querySelector('[data-testid="forms-setup"]')).not.toBeNull();
});

test("an old settings#voice link stays on Integrations, where Voice & Channels opens its own panel", async () => {
  window.location.hash = "#voice";
  await act(async () => root.render(<SettingsSources />));
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(container.querySelector('[aria-label="Integrations"] [aria-current="page"]').textContent).toBe("Voice & Channels");
  expect(container.querySelector('[data-testid="voice-channels"]')).not.toBeNull();
});

test("an old settings#billing link opens the Billing tab", async () => {
  window.location.hash = "#billing";
  await act(async () => root.render(<SettingsSources />));
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w1/settings/billing#billing", { replace: true });
});
