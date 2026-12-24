import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Leads, { callResult, sourceName, pageList, contactTimes, dayLabel, filterParams, leadStatusLine, nextOwner, parseCsv, stageTone } from "./Leads";
import api from "../../lib/api";

let mockParams = new URLSearchParams("");
const mockNavigate = jest.fn();
let aiToday = { actions: [] };
const mockSetParams = jest.fn((next) => { mockParams = new URLSearchParams(next); });
const mockShell = { reloadCounts: jest.fn(), analytics: { totals: { leads: 38 }, status_counts: { new: 14, ai_qualified: 9, won: 6, lost: 3 } } };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", name: "Northwind Studio" }, shell: mockShell }), useSearchParams: () => [mockParams, mockSetParams], useNavigate: () => mockNavigate, useParams: () => ({ wsId: "w1" }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock("../../components/LeadSmsCompose", () => ({ open }) => (open ? <div data-testid="sms" /> : null));
jest.mock("../../components/LeadWhatsAppCompose", () => ({ open }) => (open ? <div data-testid="whatsapp" /> : null));
jest.mock("../../components/AuthenticatedDocumentLink", () => ({ href, children }) => <a href={href}>{children}</a>);
jest.mock("../../lib/pushNotifications", () => ({ currentDevice: () => Promise.resolve({ supported: false }), enablePush: jest.fn() }));
jest.mock("../../components/SalesTeam", () => ({ useSalesPeople: () => [{ id: "a1", name: "Ravi", role: "sales_agent", active: true }, { id: "p1", name: "Northstar", role: "channel_partner", active: true }] }));
jest.mock("../../lib/timezone", () => ({ ...jest.requireActual("../../lib/timezone"), inputToUtc: (value) => `${value}:00Z` }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const STATES = [{ key: "new", label: "New" }, { key: "ai_qualified", label: "Qualified" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }];
const FIELDS = [{ key: "full_name", label: "Name", type: "text", required: true }, { key: "phone", label: "Phone", type: "phone", required: true }, { key: "email", label: "Email", type: "email" }];
const PRIYA = { id: "l1", status: "ai_qualified", field_values: { full_name: "Priya Sharma", company: "Lumen Labs", source: "Meta ad", phone: "+919820144518", email: "priya@lumenlabs.io" }, qualification_score: 82, qualification_status: "qualified", qualification_data: { budget: "₹2–3 lakh" }, lead_notes: [{ id: "n1", body: "Proposal drafted", created_at: new Date().toISOString() }] };
const MEERA = { id: "l2", status: "new", field_values: { full_name: "Meera Joshi", company: "Atlas Learning" }, qualification_call: { status: "in_progress" } };
const tomorrow = new Date(Date.now() + 86400000).toISOString();
const SNAPSHOTS = { l1: { last_response: "Send the proposal by Wednesday.", last_response_at: new Date().toISOString(), last_response_source: "call", next_action: { id: "r1", title: "Approve proposal email", due_at: tomorrow } }, l2: { last_response: "", next_action: null } };

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.includes(text));
const tool = (label) => container.querySelector(`.ld-panel-buttons [aria-label="${label}"]`) || undefined;
const serve = () => api.get.mockImplementation((url, options) => Promise.resolve({ data:
  url.endsWith("/settings") ? { states: STATES, fields: FIELDS }
  : url.endsWith("/follow-ups/snapshots") ? SNAPSHOTS
  : url.endsWith("/insights") ? { next_action: "Lead with the 6-week launch plan.", signals: [] }
  : url.endsWith("/ai-ops/today") ? aiToday
  : url.endsWith("/qualification/profiles") ? { calling_settings: { call_mode: "scheduled", calling_window: { start: "09:30", end: "19:00" } } }
  : url.endsWith("/pipeline-value") ? { value_minor: 1250000, currency: "INR" }
  : url.endsWith("/leads/l1") ? PRIYA
  : options?.params?.status ? { items: options.params.status === "new" ? [MEERA] : options.params.status === "ai_qualified" ? [PRIYA] : [], total: options.params.status === "new" ? 14 : options.params.status === "ai_qualified" ? 1 : 0 }
  : { items: [PRIYA, MEERA], total: 38, page: 1, limit: 20 } }));
const render = async () => { await act(async () => root.render(<Leads />)); await flush(); };

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockParams = new URLSearchParams(""); aiToday = { actions: [] }; window.sessionStorage.clear(); window.localStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  serve();
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("helpers describe stages, days, call states and CSV rows", () => {
  expect([stageTone("new"), stageTone("ai_qualified"), stageTone("site_visit"), stageTone("proposal"), stageTone("won"), stageTone("lost")]).toEqual(["new", "qualified", "meeting", "proposal", "won", "lost"]);
  const now = new Date("2026-12-04T10:00:00");
  expect(dayLabel("2026-12-04T14:30:00", true, now)).toBe("Today 14:30");
  expect(dayLabel("2026-12-05T09:00:00", false, now)).toBe("Tomorrow");
  expect(leadStatusLine(MEERA, null, now)).toEqual(["AI call in progress", "hot"]);
  expect(leadStatusLine({ qualification_call: { status: "no_answer" } }, null, now)).toEqual(["", "muted"]); // a call result is not a next action: the badge beside the name shows it
  expect(leadStatusLine({}, { next_action: { title: "Call back", due_at: "2026-12-03T09:00:00" } }, now)[1]).toBe("error");
  expect(parseCsv('Name,Phone\n"Shah, Karan",+91 98\n')).toEqual({ headers: ["Name", "Phone"], rows: [["Shah, Karan", "+91 98"]] });
});

test("the list shows stage tabs with counts, last response and next action, and filters by stage", async () => {
  await render();
  expect([...container.querySelectorAll(".ld-tabs button")].map((tab) => tab.textContent)).toEqual(["All 38", "New 14", "Qualified 9", "Won 6"]);
  // The stage cell is a dropdown; its option names are left out of the row text.
  const rows = [...container.querySelectorAll("tbody tr")].map((row) => { const copy = row.cloneNode(true); copy.querySelectorAll("select").forEach((select) => select.replaceWith(row.querySelector(`select[aria-label="${select.getAttribute("aria-label")}"]`).selectedOptions[0].textContent)); return copy.textContent; });
  expect(rows[0]).toContain("Priya SharmaAI QualifiedLumen Labs · Meta adQualifiedSend the proposal by Wednesday.call · TodayApprove proposal emailTomorrow");
  expect(rows[0]).toContain(" · You");
  expect(rows[1]).toContain("Meera JoshiAtlas LearningNew—AI call in progress · AI");
  expect(container.querySelector(".ld-foot").textContent).toBe("Filters include created date, lead source, acquisition channel, sales agent, channel partner, tags, Lost, Junk, test leads and Trash. Select several leads to change stage, assign or ask the AI Manager to act on them together.");
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/follow-ups/snapshots", { params: { lead_ids: "l1,l2" } });
  await act(async () => button("New 14").click());
  expect(mockSetParams.mock.calls.at(-1)[0].toString()).toBe("stage=new");
  await act(async () => container.querySelector(".ld-name").click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l1");
});

test("the pipeline shows a column per open stage with a few leads and a way to see more", async () => {
  mockParams = new URLSearchParams("view=pipeline");
  await render();
  const columns = [...container.querySelectorAll(".ld-col")];
  expect(columns.map((column) => column.querySelector(".ld-col-top").textContent)).toEqual(["NEW14", "QUALIFIED1", "WON0"]);
  expect(columns[0].textContent).toContain("Meera JoshiAtlas Learning");
  // Weight order on a card: who (name, phone, source, stage), then the next step, then quiet background.
  const first = columns[0].querySelector(".ld-card");
  expect(first.querySelector(".ld-card-who .ld-card-move").value).toBe("new");
  expect(first.querySelector(".ld-card-next").textContent).toContain("AI call in progress");
  expect(columns[0].textContent).toContain("Show 13 more");
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { status: "new", page: 1, limit: 3 } });
  expect(container.querySelector("h1")).toBeNull(); // the section name is in the top bar
  expect(container.querySelector(".ld-hint")).toBeNull();   // the drag hint shows when you hover a card
  // Resting the pointer on a card shows the drag help in a wrapping tooltip, not a cut-off browser title.
  expect(columns[0].querySelector(".ld-card").hasAttribute("title")).toBe(false);
  await act(async () => columns[0].querySelector(".ld-card").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  await act(() => new Promise((done) => setTimeout(done, 600)));
  expect(document.querySelector(".ld-tip").textContent).toBe("Drag this card onto another stage to move the lead, or use Move to…. Near the edges the board scrolls by itself.");
  await act(async () => columns[0].querySelector(".ld-card").dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
  expect(document.querySelector(".ld-tip")).toBeNull();
  expect(container.querySelector(".ld-value").textContent).toMatch(/^Pipeline value .*12,500/);
  // The Calling button sits in the header row beside Add lead and opens Settings › CRM settings › Calling.
  const calling = container.querySelector(".ld-head-actions .ld-calling");
  expect(calling.getAttribute("href")).toBe("/app/w/w1/settings/crm/calling");
  expect([calling.getAttribute("data-tip"), calling.getAttribute("aria-label")]).toEqual(["Calling · Scheduled · 09:30", "Calling: Scheduled · 09:30. Open calling settings"]);
  expect(button("Filters")).toBeTruthy();
  // The toolbar is the same as in List: stage tabs, Import CSV and Select stay; only the view changes.
  expect(container.querySelector('.ld-head [role="tablist"]')).not.toBeNull();
  expect(container.querySelector('.ld-head-actions [aria-label="Import CSV"]')).not.toBeNull();
  expect(button("Select")).toBeTruthy();
  // A card opens the lead beside the board, as in the list; the full page is one click further.
  await act(async () => columns[0].querySelector(".ld-card-open").click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l2");
  expect(mockNavigate).not.toHaveBeenCalledWith("/app/w/w1/leads/l2");
  // Dragging the card onto another column changes its stage.
  api.patch.mockResolvedValue({ data: {} });
  const fire = (node, type) => act(async () => { const event = new Event(type, { bubbles: true, cancelable: true }); event.dataTransfer = { setData: jest.fn() }; node.dispatchEvent(event); });
  await fire(columns[0].querySelector(".ld-card"), "dragstart");
  await fire(columns[1], "dragover");
  expect(container.querySelectorAll(".ld-col")[1].dataset.over).toBe("true");
  expect(container.querySelectorAll(".ld-col")[1].querySelector(".ld-drop").textContent).toBe("Drop here to move to Qualified");   // shows where the card lands
  expect(container.querySelectorAll(".ld-col")[0].querySelector(".ld-drop")).toBeNull();
  await fire(columns[1], "drop");
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l2", { status: "ai_qualified" });
  // The same move without dragging: the card's own list.
  const move = container.querySelector(".ld-col .ld-card-move");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(move, "won"); move.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l2", { status: "won" });
});

test("a selected lead opens beside the list with stage, contact actions and a follow-up to save", async () => {
  mockParams = new URLSearchParams("lead=l1");
  api.patch.mockResolvedValue({ data: { ...PRIYA, status: "won" } });
  api.post.mockResolvedValue({ data: {} });
  await render();
  const panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  expect([...panel.querySelectorAll(".ld-contact li")].map((item) => item.textContent).slice(0, 3)).toEqual(["Lumen Labs", "+919820144518", "priya@lumenlabs.io"]);
  // Open full view is an icon with a hover hint, beside the close icon.
  const fullView = panel.querySelector('a[href="/app/w/w1/leads/l1"]');
  expect([fullView.getAttribute("aria-label"), fullView.getAttribute("data-tip"), fullView.textContent]).toEqual(["Open full view", "Open full view", ""]);
  expect(panel.querySelector('button[aria-label="Close lead panel"]')).not.toBeNull();
  // The lead menu comes first in the scrolling body, above the lead summary, so a tab is always one click away.
  const body = panel.querySelector(".ld-panel-body");
  expect(body.querySelector(".lt").firstElementChild.getAttribute("role")).toBe("tablist");
  expect(body.querySelector(".lt-intro > .ld-box")).not.toBeNull();
  // Tag, stage, WhatsApp, SMS, call, email and trash are icons left of Open full view and Close, each named on hover.
  const toolbar = [...panel.querySelector('[role="toolbar"][aria-label="Lead actions"]').querySelectorAll("button, a, select")];
  expect(toolbar.map((node) => node.getAttribute("aria-label"))).toEqual(["Add tag", "Lead stage", "WhatsApp", "SMS", "Call with AI", "Email", "Move to Trash", "Open full view", "Close lead panel"]);
  expect(toolbar.filter((node) => node.tagName !== "SELECT").every((node) => node.querySelector("svg") && node.textContent === "")).toBe(true);
  expect(tool("Email").getAttribute("href")).toBe("mailto:priya@lumenlabs.io");
  expect(panel.querySelector(".lx-tag-add")).toBeNull();
  await act(async () => tool("Add tag").click());
  expect(panel.querySelector(".lx-tag-menu")).not.toBeNull();
  await act(async () => tool("Add tag").click());
  expect(panel.querySelector(".lx-tag-menu")).toBeNull();
  const tabs = [...panel.querySelectorAll('[role="tab"]')];
  expect(tabs.map((tab) => tab.textContent)).toEqual(["AI Insights", "Details", "Qualification", "Follow-Up", "Payments", "Receipts", "Invoice", "Notes"]);
  expect(panel.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe("Details");
  expect(panel.querySelector(".lx-history").textContent).toContain("Proposal drafted");
  await act(async () => tabs[2].click());
  await flush();
  expect(panel.querySelector(".lx-score").textContent).toBe("82/ 100 · Qualified");
  await act(async () => tabs[0].click());
  await flush();
  expect(panel.textContent).toContain("Lead with the 6-week launch plan.");
  await act(async () => tool("WhatsApp").click());
  expect(container.querySelector('[data-testid="whatsapp"]')).not.toBeNull();
  await act(async () => tool("SMS").click());
  expect(container.querySelector('[data-testid="sms"]')).not.toBeNull();
  const select = panel.querySelector("select");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "won"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });

  await act(async () => button("Record outcome").click());
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Approve proposal email");
  await act(async () => [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Record outcome").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/r1", { status: "done", outcome: "" });
});

test("filters are sent to the list and several leads are changed together", async () => {
  expect(filterParams({ source: " Meta ", tags: "Hot", acquisition_channel: "referral", sales_agent_id: "a1", lost: true, junk: true, test_leads: true, trashed: false, created_from: "", created_before: "" }))
    .toEqual({ source: "Meta", tags: "Hot", acquisition_channel: "referral", sales_agent_id: "a1", status: "lost", junk: "only", test_leads: "only" });
  expect(nextOwner(MEERA, {}, undefined)).toEqual(["AI", "ai"]);
  expect(nextOwner(PRIYA, {}, { agent_name: "Ping" })).toEqual(["AI · Ping", "ai"]);
  expect(nextOwner(PRIYA, SNAPSHOTS.l1, { agent_name: "Ping" })).toEqual(["You", "you"]);

  aiToday = { actions: [{ id: "x1", lead_id: "l2", kind: "email", status: "awaiting_approval", purpose_label: "Send the intro email", agent_name: "Ping" }] };
  await render();
  expect([...container.querySelectorAll("tbody tr")][1].textContent).toContain("Send the intro emailWaiting for your yes · AI · Ping");
  await act(async () => button("Filters").click());
  const junk = [...container.querySelectorAll(".ld-filter-checks label")].find((label) => label.textContent === "Junk").querySelector("input");
  await act(async () => junk.click());
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { page: 1, limit: 25, junk: "only" } });
  expect([...container.querySelectorAll(".ld-filters .sm-field")].map((label) => label.firstChild.textContent)).toEqual(["Lead source", "Campaign", "Acquisition channel", "Sales agent", "Lead brought by", "Channel partner", "Tag", "Created from", "Created until"]);

  expect(container.querySelector(".ld-bulk")).toBeNull();
  expect(container.querySelector('input[aria-label="Select all leads on this page"]')).toBeNull(); // no ticks until Select
  await act(async () => button("Select").click());
  expect(container.querySelector(".ld-bulk").textContent).toContain("Tick the leads");
  await act(async () => container.querySelector('input[aria-label="Select all leads on this page"]').click());
  expect(container.querySelector(".ld-bulk").textContent).toContain("2 selected");
  api.post.mockResolvedValue({ data: { updated: 1, updated_ids: ["l1"], failed: [{ id: "l2", detail: "Sales credit is locked after conversion" }] } });
  const pick = (label, value) => act(async () => { const node = container.querySelector(`select[aria-label="${label}"]`); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("change", { bubbles: true })); });
  await pick("Assign the selected leads", "a1");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/bulk", { action: "assign", sales_assignment: { sales_agent_id: "a1" }, lead_ids: ["l1", "l2"] });
  expect(container.querySelector(".ld-bulk").textContent).toContain("1 selected"); // the lead that failed stays ticked
  api.post.mockResolvedValue({ data: { updated: 1, updated_ids: ["l2"], failed: [] } });
  await pick("Change stage of the selected leads", "won");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/bulk", { action: "stage", status: "won", lead_ids: ["l2"] });
  expect(container.querySelector(".ld-bulk").textContent).toContain("Tick the leads");
  await act(async () => [...container.querySelectorAll(".ld-bulk button")].find((node) => node.textContent === "Cancel").click());
  expect(container.querySelector(".ld-bulk")).toBeNull();
  expect(container.querySelector(".ld-tick")).toBeNull();
});

test("clicking anywhere on a row opens the lead, but the row's own buttons keep their job", async () => {
  await render();
  const row = container.querySelector("tbody tr");
  await act(async () => row.querySelectorAll("td")[2].click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l1");
  mockSetParams.mockClear();
  await act(async () => row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l1");
  mockSetParams.mockClear();
  await act(async () => [...row.querySelectorAll("button")].find((node) => node.textContent === "Follow up").click());
  expect(mockSetParams.mock.calls.filter(([next]) => typeof next !== "function" && next.get("lead"))).toEqual([]);
});

test("the pager pages through the list with the page kept in the address", async () => {
  expect(pageList(1, 13)).toEqual([1, 2, "…", 13]);
  expect(pageList(6, 13)).toEqual([1, "…", 5, 6, 7, "…", 13]);
  expect(pageList(2, 3)).toEqual([1, 2, 3]);
  mockParams = new URLSearchParams("page=2");
  await render();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { page: 2, limit: 25 } });
  expect(container.querySelector(".ld-pager-count").textContent).toBe("Showing 26–38 of 38");
  expect(container.querySelector('.ld-page[aria-current="page"]').textContent).toBe("2");
  await act(async () => container.querySelector('button[aria-label="Page 1"]').click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("page")).toBeNull();
  mockParams = new URLSearchParams("");
  await render();
  await act(async () => container.querySelector('button[aria-label="Next page"]').click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("page")).toBe("2");
  await act(async () => { const node = container.querySelector('select[aria-label="Leads per page"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(node, "50"); node.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { page: 1, limit: 50 } });
  expect(container.querySelector(".ld-pager-count").textContent).toBe("Showing 1–38 of 38");
});

test("the split panel offers approve and send, record outcome and suggest with AI", async () => {
  mockParams = new URLSearchParams("lead=l1");
  aiToday = { actions: [{ id: "x1", lead_id: "l1", kind: "email", status: "awaiting_approval", purpose_label: "Send the proposal email", agent_name: "Ping" }] };
  api.post.mockResolvedValue({ data: { title: "Call to confirm", reason: "She asked for a call" } });
  await render();
  const panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  // The page keeps the same header, switch, stage tabs and tools as the list while a lead is open beside it.
  // Row 1: the stages on the left; Calling, Import CSV, the Leads | Customers switch and Add lead on the right.
  expect(container.querySelector(".ld-head > .ld-tabs")).not.toBeNull();
  expect(container.querySelector(".ld-head-actions nav[aria-label=\"Leads and customers\"]")).not.toBeNull();
  // Row 2: search, Filters and List | Pipeline only.
  expect(container.querySelector(".ld-bar .ld-tabs")).toBeNull();
  expect(container.querySelector(".ld-bar .ld-tools .ld-search")).not.toBeNull();
  expect(container.querySelector(".ld-head p")).toBeNull();
  expect(container.querySelector('.ld-head-actions [aria-label="Import CSV"]').getAttribute("data-tip")).toBe("Import CSV");
  expect(container.querySelector('nav[aria-label="Leads and customers"]')).not.toBeNull();
  expect([...container.querySelectorAll(".ld-tabs button")].map((tab) => tab.textContent)).toEqual(["All 38", "New 14", "Qualified 9", "Won 6"]);
  expect(container.querySelector(".ld-side .ld-search, .ld-side .ld-chips")).toBeNull();
  expect(button("Select")).toBeUndefined();
  expect([...panel.querySelector(".ld-panel-body .lt-intro > .ld-box").querySelectorAll(".ld-box-actions button")].map((node) => node.textContent)).toEqual(["Approve and send", "Record outcome", "Suggest with AI"]);
  await act(async () => button("Approve and send").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/x1/approve", {});
  await act(async () => button("Suggest with AI").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/follow-up/suggest");
  expect(container.querySelector('[role="dialog"] input[placeholder="Call to confirm the meeting"]').value).toBe("Call to confirm");
});

test("the panel starts an AI call, moves the lead to Trash, restores a trashed lead and remembers the tab", async () => {
  mockParams = new URLSearchParams("lead=l1");
  window.confirm = jest.fn(() => true);
  api.post.mockResolvedValue({ data: { status: "started", agent_display_name: "Rova" } });
  api.delete.mockResolvedValue({ data: {} });
  await render();
  let panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  await act(async () => [...panel.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "Notes").click());
  expect(panel.textContent).toContain("Proposal drafted");
  await act(async () => tool("Call with AI").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/calls/outbound", {});
  await act(async () => tool("Move to Trash").click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1");
  expect(mockSetParams).toHaveBeenCalled();

  act(() => root.unmount()); root = createRoot(container);
  mockParams = new URLSearchParams("lead=l1");
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/settings") ? { states: STATES, fields: FIELDS } : url.endsWith("/leads/l1") ? { ...PRIYA, deleted_at: "2026-12-01T00:00:00Z", delete_after: "2026-12-31T00:00:00Z", field_values: { ...PRIYA.field_values, phone: "" } }
    : url.endsWith("/follow-ups/snapshots") ? SNAPSHOTS : url.endsWith("/ai-ops/today") ? aiToday : { items: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { ...PRIYA, deleted_at: null } });
  await render();
  panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  expect(panel.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe("Notes");
  expect(panel.textContent).toContain("This lead is in trash and can be restored until 31 Dec 2026.");
  expect(tool("Call with AI")).toBeUndefined();
  await act(async () => button("Restore").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/restore", {});
  expect(tool("Call with AI").disabled).toBe(false);
});

test("the stage in a table row changes from its dropdown, without opening the lead", async () => {
  api.patch.mockResolvedValue({ data: {} });
  await render();
  const select = container.querySelector('tbody select[aria-label="Stage for Priya Sharma"]');
  expect(select.value).toBe("ai_qualified");
  const opened = mockSetParams.mock.calls.length;
  await act(async () => { select.value = "won"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });
  expect(mockSetParams.mock.calls.length).toBe(opened);
});

test("a booked meeting and the next AI call show in the lead's status line and its contact times", () => {
  const now = new Date("2026-12-14T12:00:00");
  const meeting = { status: "confirmed", start: "2026-12-15T14:00:00", owner_call: "not_needed" };
  expect(leadStatusLine({}, { meeting }, now)).toEqual(["Meeting · Tomorrow 14:00", "info"]);
  expect(leadStatusLine({}, { meeting: { status: "proposed", start: "2026-12-15T14:00:00" } }, now)[0]).toBe("Meeting asked · waiting for your yes");
  expect(leadStatusLine({}, { next_call: { at: "2026-12-14T15:30:00" } }, now)).toEqual(["AI call · Today 15:30", "amber"]);
  const rows = contactTimes({ last_call: { at: "2026-12-14T11:52:00", outcome: "CONNECTED" }, next_call: null, meeting }, { qualification_call: { status: "completed" } });
  expect(rows.map((row) => row[0])).toEqual(["LAST CALL", "NEXT AI CALL", "MEETING"]);
  expect(rows[0][1]).toMatch(/· answered$/);
  expect(rows[1][1]).toBe("None planned");
  expect(rows[2][1]).toMatch(/· confirmed$/);
  expect(rows[2][2]).toBe("Decided · no more calls to you");
});

test("each lead row names what its latest AI call found", () => {
  expect(callResult({ last_call_outcome: "NO_ANSWER", qualification_call: { status: "scheduled" } })).toEqual(["No answer", "warn"]); // a retry is booked, the result still shows
  expect(callResult({ last_call_outcome: "BUSY", qualification_call: { status: "failed" } })).toEqual(["Busy", "warn"]);
  expect(callResult({ last_call_outcome: "UNREACHABLE" })).toEqual(["Not connected", "warn"]);
  expect(callResult({ qualification_call: { status: "failed", last_error: "Provider rejected call request" } })).toEqual(["Call failed", "error"]);
  expect(callResult({ last_call_outcome: "CONNECTED", lead_status: "QUALIFIED", status: "ai_qualified" })).toEqual(["AI Qualified", "success"]);
  expect(callResult({ last_call_outcome: "CONNECTED", lead_status: "UNQUALIFIED" })).toEqual(["Not qualified", "muted"]);
  expect(callResult({ lead_status: "JUNK", last_call_outcome: "INVALID_NUMBER", qualification_call: { status: "failed", qualification_category: "junk" } })).toEqual(["Junk", "error"]);
  expect(callResult({ last_call_outcome: "NO_ANSWER", qualification_call: { status: "ringing" } })).toEqual(["", ""]);
  expect(callResult({ qualification_call: { status: "scheduled" } })).toEqual(["", ""]);
});

test("the lead source reads in plain words", () => {
  expect(sourceName("manual")).toBe("Added by hand");
  expect(sourceName("MANUAL")).toBe("Added by hand");
  expect(sourceName("website_chat")).toBe("Website chat");
  expect(sourceName("sarvam_inbound")).toBe("Inbound call");
  expect(sourceName("Meta ad")).toBe("Meta ad");
  expect(sourceName("")).toBe("");
});

test("Add note on a row opens a note box and saves the note on that lead without opening it", async () => {
  await render();
  const row = container.querySelector("tbody tr");
  mockSetParams.mockClear();
  await act(async () => [...row.querySelectorAll("button")].find((node) => node.textContent === "Add note").click());
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.querySelector("h2").textContent).toBe("Add a note for Priya Sharma");
  const save = [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Save note");
  expect(save.disabled).toBe(true);
  const box = dialog.querySelector("textarea");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, "Wants the price list on WhatsApp"); box.dispatchEvent(new Event("input", { bubbles: true })); });
  api.post.mockResolvedValue({ data: {} });
  await act(async () => save.click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/notes", { body: "Wants the price list on WhatsApp" });
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(mockSetParams.mock.calls.filter(([next]) => typeof next !== "function" && next.get("lead"))).toEqual([]);
});

test("in the pipeline a stage tab narrows the board to that stage", async () => {
  mockParams = new URLSearchParams("view=pipeline&stage=ai_qualified");
  await render();
  expect([...container.querySelectorAll(".ld-col")].map((column) => column.querySelector(".ld-col-top").textContent)).toEqual(["QUALIFIED1"]);
  expect(container.querySelector('.ld-head [aria-selected="true"]').textContent).toMatch(/^Qualified /);
  // On its own the stage fills the width as a grid of normal-sized cards, and loads more of them.
  expect(container.querySelector(".ld-board").hasAttribute("data-single")).toBe(true);
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { status: "ai_qualified", page: 1, limit: 12 } });
});

test("each pipeline card has last response, next action, Add note and Follow up; a column can tick all and act on them", async () => {
  mockParams = new URLSearchParams("view=pipeline");
  window.confirm = jest.fn(() => true);
  await render();
  let column = container.querySelectorAll(".ld-col")[0];
  const card = column.querySelector(".ld-card");
  const parts = [...card.children].map((node) => node.className);
  expect(parts.indexOf("ld-card-top")).toBeLessThan(parts.indexOf("ld-card-next"));
  // No follow-up planned yet: the next-action box offers one; Add note is a quiet link at the bottom.
  expect(card.querySelector(".ld-card-next .ld-card-cta").textContent).toBe("+ Add follow-up");
  expect([...card.querySelectorAll(".ld-card-actions button")].map((node) => node.textContent)).toEqual(["Add note"]);
  await act(async () => card.querySelector(".ld-card-cta").click());
  expect(document.querySelector('[role="dialog"]').textContent).toContain("Follow up with");
  await act(async () => [...document.querySelectorAll('[role="dialog"] button')].find((node) => node.textContent === "Cancel").click());
  await act(async () => card.querySelector(".ld-card-actions button").click());
  expect(document.querySelector('[role="dialog"]').textContent).toContain("Add a note for");
  await act(async () => [...document.querySelectorAll('[role="dialog"] button')].find((node) => node.textContent === "Cancel").click());
  // Select all in the column shows its actions.
  await act(async () => column.querySelector('.ld-col-all input').click());
  column = container.querySelectorAll(".ld-col")[0];
  const bar = column.querySelector(".ld-col-bulk");
  expect(bar.querySelector("b").textContent).toBe(`${column.querySelectorAll(".ld-card").length} selected`);
  expect([...bar.querySelectorAll("button")].map((node) => node.textContent)).toEqual(["Follow up", "Add note", "Move to Trash", "Clear"]);
  await act(async () => [...bar.querySelectorAll("button")].find((node) => node.textContent === "Add note").click());
  expect(document.querySelector('[role="dialog"] h2').textContent).toMatch(/^Add a note to \d+ leads?$/);
  await act(async () => [...document.querySelectorAll('[role="dialog"] button')].find((node) => node.textContent === "Cancel").click());
  api.post.mockResolvedValue({ data: { updated: 3, failed: [] } });
  await act(async () => [...container.querySelectorAll(".ld-col")[0].querySelectorAll(".ld-col-bulk button")].find((node) => node.textContent === "Move to Trash").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/bulk", expect.objectContaining({ action: "archive" }));
});

test("a lead opened from the pipeline shows beside the board, with the board still there", async () => {
  mockParams = new URLSearchParams("view=pipeline&lead=l1");
  await render();
  const split = container.querySelector(".ld-split-board");
  expect(split.querySelector(".ld-board-pane .ld-board")).not.toBeNull();
  expect(split.querySelector(".ld-panel")).not.toBeNull();
  expect(container.querySelector('.ld-view [aria-pressed="true"]').textContent).toBe("Pipeline");
  expect(container.querySelector(".ld-side")).toBeNull();   // no list beside the lead in the pipeline
});

test("Open full view shows the whole lead in a popup over the page; closing it keeps you on Leads", async () => {
  mockParams = new URLSearchParams("lead=l1");
  await render();
  const expand = container.querySelector('[aria-label="Open full view"]');
  expect(expand.getAttribute("href")).toBe("/app/w/w1/leads/l1");   // Ctrl or middle click still opens a browser tab
  await act(async () => expand.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
  expect(mockSetParams.mock.calls.at(-1)[0].get("full")).toBe("l1");
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("with ?full= the lead opens in the popup, with a new-tab link and a close button", async () => {
  mockParams = new URLSearchParams("full=l1");
  await render();
  await act(() => new Promise((done) => setTimeout(done, 50))); await flush();
  const sheet = document.querySelector(".ld-sheet");
  expect(sheet.getAttribute("role")).toBe("dialog");
  expect(sheet.querySelector(".ld-sheet-tab").getAttribute("href")).toBe("/app/w/w1/leads/l1");
  await act(async () => sheet.querySelector('[aria-label="Close full view"]').click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("full")).toBeNull();
});
