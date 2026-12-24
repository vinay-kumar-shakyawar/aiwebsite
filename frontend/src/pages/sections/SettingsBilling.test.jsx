import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsBilling from "./SettingsBilling";
import api from "../../lib/api";
import { openBillingPortal } from "../../lib/checkout";

let mockWs = { id: "w1", name: "Website leads" };
let mockUser = { name: "Sarah" };
let mockSection;
jest.mock("react-router-dom", () => ({ useParams: () => ({ section: mockSection }), useOutletContext: () => ({ ws: mockWs }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("../../lib/checkout", () => ({ ...jest.requireActual("../../lib/checkout"), openBillingPortal: jest.fn(() => Promise.resolve()) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: mockUser }) }));

const SUB = { id: "sub_1", status: "active", status_text: "Active", tone: "ok", plan: "growth_pro", plan_name: "Growth Pro", started_at: "2026-12-12T10:52:12+00:00",
  period_start: "2026-12-12T10:52:12+00:00", period_end: "2027-01-12T10:52:23+00:00", cancel_at_period_end: false, auto_renew: true,
  amount: { total: 17700, tax: 2700, subtotal: 15000, currency: "INR" }, coupon: null, can_manage: true };
const BILLING = { payments_enabled: true, plan: { id: "growth_pro", name: "Growth Pro" }, subscription: SUB, granted: null,
  payment_method: { kind: "card", brand: "visa", last4: "1450", label: "Visa •••• 1450" },
  billing: { name: "Vinay S", email: "owner@example.com", country: "IN", zipcode: "560001" },
  payments: [{ payment_id: "pay_1", date: "2026-12-12T10:52:12+00:00", description: "Growth Pro · 12 Dec – 12 Jan", plan: "growth_pro", total: 17700, tax: 2700, subtotal: 15000,
    currency: "INR", status: "paid", status_text: "Paid", method_label: "Visa •••• 1450", error: "", invoice: true },
  { payment_id: "pay_0", date: "2026-12-11T10:00:00+00:00", description: "Growth Pro", plan: "growth_pro", total: 17700, tax: 2700, subtotal: 15000,
    currency: "INR", status: "failed", status_text: "Failed", method_label: "UPI", error: "Payment declined by the bank", invoice: false }] };

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); mockWs = { id: "w1", name: "Website leads" }; mockUser = { name: "Sarah" }; mockSection = undefined; });

test("billing shows the subscription, payment method, details and every payment with its status", async () => {
  api.get.mockResolvedValue({ data: BILLING });
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/plans/billing");
  expect(document.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Billing");
  const sub = container.querySelector('[aria-label="Subscription"]');
  expect(sub.textContent).toContain("Growth Pro");
  expect(sub.querySelector(".st-pill").textContent).toBe("Active");
  expect(sub.textContent).toContain("₹17,700 / month, incl. ₹2,700 tax");
  expect(sub.textContent).toContain("Next charge12 January 2027");
  expect([...document.querySelectorAll('[aria-label="Billing"] a')].map((link) => link.textContent)).toEqual(["Plan", "Payment History", "Payment Method", "More Leads or Team Members"]);
  mockSection = "history"; await act(async () => root.render(<SettingsBilling />));
  const rows = [...container.querySelectorAll(".sb-table tbody tr")].map((row) => row.textContent);
  expect(rows).toEqual(["12 Dec 2026Growth Pro · 12 Dec – 12 JanVisa •••• 1450₹17,700incl. ₹2,700 taxPaidInvoice",
    "11 Dec 2026Growth ProPayment declined by the bankUPI₹17,700incl. ₹2,700 taxFailed—"]);
  mockSection = "payment"; await act(async () => root.render(<SettingsBilling />));
  expect(container.textContent).toContain("Visa •••• 1450");
  expect(container.textContent).toContain("CountryIndia");
  openBillingPortal.mockResolvedValue();
  await act(async () => button("Update payment method").click());
  expect(openBillingPortal).toHaveBeenCalled();
});

test("cancelling asks first, then shows the plan ends on the paid date; resume turns renewal back on", async () => {
  api.get.mockResolvedValue({ data: BILLING });
  const cancelled = { ...BILLING, subscription: { ...SUB, cancel_at_period_end: true, auto_renew: false, status_text: "Cancels on 12 Jan 2027", tone: "warn" } };
  api.post.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/cancel") ? cancelled : BILLING }));
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  await act(async () => button("Cancel subscription").click());
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("stays on until 12 January 2027");
  expect(dialog.textContent).toContain("Your leads, pipeline and settings stay.");
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Cancel subscription").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/plans/subscription/cancel", {});
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).toContain("Cancels on 12 Jan 2027");
  expect(container.textContent).toContain("Plan ends12 January 2027");
  await act(async () => button("Resume subscription").click());
  await flush();
  expect(api.post).toHaveBeenLastCalledWith("/plans/subscription/resume", {});
  expect(button("Cancel subscription")).toBeTruthy();
});

test("free accounts see an empty state and no payments; members are told the owner manages billing", async () => {
  api.get.mockResolvedValue({ data: { ...BILLING, plan: { id: "free", name: "Free" }, subscription: null, payment_method: null, payments: [], billing: { name: "Sarah", email: "s@example.com", country: "IN", zipcode: "" } } });
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  expect(container.textContent).toContain("You’re on the Free Plan");
  expect([...container.querySelectorAll("a")].find((node) => node.textContent === "Choose a plan").getAttribute("href")).toBe("/app/plans?ws=w1");
  mockSection = "history"; await act(async () => root.render(<SettingsBilling />));
  expect(container.textContent).toContain("No payments yet.");
  mockSection = "payment"; await act(async () => root.render(<SettingsBilling />));
  expect(container.textContent).toContain("None yet. It is saved when you pay.");
  mockSection = undefined;
  act(() => root.unmount());
  jest.clearAllMocks();
  mockWs = { id: "w1", name: "Website leads", access_role: "sales_agent" };
  root = createRoot(container);
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  expect(api.get).not.toHaveBeenCalledWith("/plans/billing");
  expect(container.textContent).toContain("managed by the workspace owner");
  expect([...document.querySelectorAll('[aria-label="Billing"] a')].map((link) => link.textContent)).toEqual(["Plan", "More Leads or Team Members"]);
});

test("the plan and extra leads or seats live on Billing", async () => {
  const PLAN = { region: { code: "IN", name: "India", symbol: "₹", tax_rate: 18, tax_name: "GST" }, grace_days: 15,
    current: { plan: "growth", name: "Growth", price: 5000, period_end: "2027-01-01T00:00:00+00:00" }, subscription: { status: "active", auto_renew: true, can_manage: true },
    limits: { leads: 500, team: 3, workspaces: 1 }, usage: { leads: 412, team: 2, workspaces: 1 }, trial: null,
    addons: [{ id: "leads_100", plan: "growth", label: "+100 leads", price: 300 }, { id: "member_5", plan: "growth_pro", label: "+5 team members", price: 1700 }] };
  mockWs = { id: "w9", name: "Plan workspace" };
  api.get.mockImplementation((url) => Promise.resolve({ data: url === "/plans" ? PLAN : BILLING }));
  await act(async () => root.render(<SettingsBilling />));
  await flush(); await flush();
  expect(document.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Billing");
  expect(container.querySelector('[aria-label="Current Plan"]').textContent).toContain("Current PlanGrowth · ₹5,000/month + GSTRenews 1 January 2027 · India pricing");
  mockSection = "addons"; await act(async () => root.render(<SettingsBilling />));
  const text = container.textContent;
  expect(text).toContain("More Leads or Team Members");
  expect(text).toContain("+100 leads₹300/month + GST");
  expect(text).not.toContain("+5 team members");
  const contact = [...document.querySelectorAll("a")].find((link) => link.textContent === "Contact Us");
  expect(contact.getAttribute("href")).toBe("https://mail.google.com/mail/?view=cm&fs=1&to=support%40arevei.com&su=More%20leads%20or%20team%20members");
});
