import { act } from "react";
import { createRoot } from "react-dom/client";
import Strategy, { PlanBoard } from "./Strategy";
import api from "../../lib/api";

const profile = { organisation: "Studio", offerings: "Consulting", ideal_customer: "Agencies", team_capacity: "Two salespeople", monthly_revenue_target: 200000, business_stage: "existing" };
let mockWorkspace;
const mockRefresh = jest.fn();
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: mockWorkspace, refresh: mockRefresh }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (v) => v, default: { get: jest.fn(), put: jest.fn(), post: jest.fn() } }));
let root, container;
const ready = { draft: profile, messages: [], revision: 4, ready: true, question: null, answered: 11, total: 11 };
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockWorkspace = { id: "workspace", name: "Studio", brain_status: "ready", currency: "INR" };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: ready }); api.put.mockResolvedValue({ data: {} }); api.post.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });
const button = (text) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);
const type = (field, value) => act(async () => { Object.getOwnPropertyDescriptor((field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement).prototype, "value").set.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });

test("asks one question and shows the polished answer without saving an incomplete profile", async () => {
  api.get.mockResolvedValue({ data: { ...ready, ready: false, answered: 1, draft: { organisation: "Studio" }, question: { field: "offerings", text: "What do you sell?", optional: false } } });
  api.post.mockResolvedValue({ data: { ...ready, ready: false, answered: 2, draft: { organisation: "Studio", offerings: "Website design for local businesses" },
    messages: [{ role: "user", content: "we build websites" }, { role: "assistant", content: "Website design for local businesses" }], question: { field: "ideal_customer", text: "Who buys?", optional: false } } });
  await act(async () => root.render(<Strategy />));
  expect(container.querySelector("h1")).toBeNull(); // the section name is in the top bar
  expect(container.querySelector('a[href="/app/w/workspace/brain"]').textContent).toBe("← Business Brain");
  expect(container.textContent).toContain("What do you sell?");
  expect(container.textContent).toContain("0 of 6");
  expect(container.textContent).toContain("offeringsWaiting for your answer");
  expect([...container.querySelectorAll(".bn-brief")[0].querySelectorAll("li p:first-child span")].map((node) => node.textContent)).toEqual(["Revenue goal", "Team capacity", "Average project", "Focus segment", "Channels", "Constraints"]);
  expect(button("I’m not sure yet — skip")).toBeTruthy();   // always offered, also for a question the plan needs
  await type(container.querySelector("#sales-answer"), "we build websites");
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/conversation", { answer: "we build websites", field: "offerings", revision: 4 });
  expect(container.textContent).toContain("Who buys?");
  expect(container.textContent).toContain("✓ offeringsReviseWebsite design for local businesses");
  expect(api.put).not.toHaveBeenCalled();
});

test("quick replies answer in one click, and skipping a question sends no invented answer", async () => {
  const asking = { ...ready, ready: false, draft: { organisation: "Studio" }, facts: { average_deal: 240000 },
    question: { field: "ideal_customer", text: "Who do you want to win more of?", optional: false, suggestions: ["Funded startups", "Clinics and health brands", "Both equally"] } };
  api.get.mockResolvedValue({ data: asking }); api.post.mockResolvedValue({ data: asking });
  await act(async () => root.render(<Strategy />));
  expect([...container.querySelectorAll('[aria-label="Quick replies"] button')].map((node) => node.textContent)).toEqual(["Funded startups", "Clinics and health brands", "Both equally"]);
  expect(container.textContent).toContain("✓ Average project₹2.4L (from your won deals)");
  await act(async () => button("Both equally").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/conversation", { answer: "Both equally", field: "ideal_customer", revision: 4 });
  await act(async () => button("I’m not sure yet — skip").click());
  expect(api.post).toHaveBeenLastCalledWith("/workspaces/workspace/sales/conversation", { answer: "", field: "ideal_customer", revision: 4, skip: true });
});

test("completes the reviewed context before preparing strategy", async () => {
  await act(async () => root.render(<Strategy />));
  const lengths = container.querySelector('[role="radiogroup"][aria-label="Plan length"]');
  expect([...lengths.querySelectorAll("button")].map((node) => [node.textContent, node.getAttribute("aria-checked")])).toEqual([["1 month", "false"], ["3 months", "true"], ["6 months", "false"], ["12 months", "false"]]);
  await act(async () => [...lengths.querySelectorAll("button")].find((node) => node.textContent === "6 months").click());
  await act(async () => button("Complete sales strategy").click());
  expect(api.put).toHaveBeenCalledWith("/workspaces/workspace/sales/profile", expect.objectContaining(profile));
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy", { months: 6 });
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test("saves context without generating a strategy before Brain training", async () => {
  mockWorkspace.brain_status = "building";
  await act(async () => root.render(<Strategy />));
  await act(async () => button("Save sales context").click());
  expect(api.put).toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
});

test("failed answers remain in the composer and show the clarification", async () => {
  api.get.mockResolvedValue({ data: { ...ready, ready: false, question: { field: "monthly_revenue_target", text: "Revenue target?", optional: false } } });
  api.post.mockRejectedValue({ response: { data: { detail: "What target amount do you mean?" } } });
  await act(async () => root.render(<Strategy />));
  const field = container.querySelector("#sales-answer");
  await type(field, "a lot");
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(field.value).toBe("a lot"); expect(container.querySelector('[role="alert"]').textContent).toContain("What target amount");
});

test("shows the saved strategy with its headline, targets and month plan, and revising reopens a question", async () => {
  mockWorkspace = { ...mockWorkspace, strategy_summary: "Win more agencies by answering first. Follow up every proposal within a day.", sales_profile: { ...profile, monthly_sales_budget: 50000 },
    sales_strategy: { generated_at: "2026-06-01T05:00:00+00:00" }, roadmap: [{ month_number: 1, theme: "Fill the pipeline", goal: "20 qualified leads", kpis: ["Leads", "Win rate"], initiatives: ["Answer in 5 minutes"] }] };
  await act(async () => root.render(<Strategy />));
  expect(container.querySelector("#bn-strat").textContent).toBe("Win more agencies by answering first.");
  const plan = container.querySelector(".bn-plan").textContent;
  expect(plan).toContain("draft from 1 June");
  expect(plan).toContain("Follow up every proposal within a day.");
  expect(plan).toContain("Revenue₹2L/month");
  expect(plan).toContain("Sales budget₹50,000/month");
  expect(plan).not.toContain("Answer in 5 minutes");   // months open from the list on the left
  await act(async () => button("Month 1").click());
  const month = container.querySelector(".bn-month").textContent;
  expect(month).toContain("Month 1Fill the pipeline20 qualified leads");
  expect(month).toContain("MeasuresLeadsWin rate");
  expect(month).toContain("Answer in 5 minutes");
  await act(async () => container.querySelector('[aria-label="Revise team capacity"]').click());
  expect(container.textContent).toContain("Who handles sales, and how many conversations can they manage daily?");
  expect(button("Cancel revision")).toBeTruthy();
});

test("a plan with targets shows the three tiles and named months, and scheduling it reports what was added", async () => {
  mockWorkspace = { ...mockWorkspace, strategy_summary: "Grow from 7L to 12L. Focus on funded startups.", sales_profile: { ...profile, monthly_revenue_target: 1200000 },
    sales_strategy: { generated_at: new Date().toISOString(), current_monthly_revenue: 700000, target_monthly_revenue: 1200000, pipeline_needed: "~20 qualified leads/month", conversion_target: "Proposal → won: 35%",
      months: [{ month_number: 1, name: "December", target_revenue: 850000, theme: "Fill the pipeline", goal: "20 qualified leads", kpis: [], initiatives: [] }] } };
  api.post.mockResolvedValue({ data: { ok: true, created: 3, months: 1 } });
  await act(async () => root.render(<Strategy />));
  const plan = container.querySelector(".bn-plan");
  expect(plan.textContent).toContain("draft from this month");
  expect([...plan.querySelectorAll(".bn-tile")].map((node) => node.textContent)).toEqual(["Revenue₹7L → ₹12L/month", "Pipeline needed~20 qualified leads/month", "Conversion targetProposal → won: 35%"]);
  expect(plan.textContent).toContain("“Schedule the plan” turns each month into steps you track under that month. Nothing reaches leads from these steps.");
  expect([...plan.querySelectorAll('nav[aria-label="Plan sections"] button')].map((node) => node.textContent)).toEqual(["Overview", "Month 1 · December"]);
  await act(async () => button("Month 1 · December").click());
  expect(plan.querySelector(".bn-month-top").textContent).toBe("Month 1 · DecemberTarget ₹8.5L");
  await act(async () => button("Schedule the plan").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy/schedule");
  expect(mockRefresh).toHaveBeenCalled();
});

test("the owner can write their own strategy with any sections, and a target said in words is shown as said", async () => {
  api.get.mockResolvedValue({ data: { ...ready, draft: { ...profile, monthly_revenue_target: null, revenue_target_note: "Double last year's sales", business_stage: "Franchise of a parent brand" } } });
  await act(async () => root.render(<Strategy />));
  expect(container.textContent).toContain("Double last year's sales");
  expect(container.textContent).toContain("Franchise of a parent brand");
  expect(container.querySelector("[aria-label='Give the AI more context']").textContent).toContain("Upload a document");
  await act(async () => button("Write my own strategy").click());
  const dialog = document.querySelector("[role='dialog']");
  await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "+ Add a section").click());
  const [summary, details] = dialog.querySelectorAll("textarea");
  const title = dialog.querySelector("input[type='text']");
  await type(summary, "Grow through referrals");
  await type(title, "Pricing rules");
  await type(details, "Never discount more than 10%");
  await act(async () => dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.put).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy", { strategy_summary: "Grow through referrals", sections: [{ title: "Pricing rules", body: "Never discount more than 10%" }] });
});

test("changing the plan length asks first, then rebuilds the plan with the new length", async () => {
  mockWorkspace = { ...mockWorkspace, strategy_summary: "Grow. Keep going.", sales_strategy: { generated_at: new Date().toISOString(), plan_months: 3,
    months: [1, 2, 3].map((n) => ({ month_number: n, theme: `Theme ${n}`, goal: "Goal", kpis: [], initiatives: [] })) } };
  api.post.mockResolvedValue({ data: {} });
  await act(async () => root.render(<Strategy />));
  const lengths = container.querySelector('.bn-plan [role="radiogroup"]');
  expect(lengths.querySelector('[aria-checked="true"]').textContent).toBe("3 months");
  await act(async () => [...lengths.querySelectorAll("button")].find((node) => node.textContent === "12 months").click());
  expect(api.post).not.toHaveBeenCalled();
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Rebuild as a 12 months plan?");
  await act(async () => [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Rebuild plan").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy", { months: 12 });
  expect(mockRefresh).toHaveBeenCalled();
});

test("each month lists its scheduled steps on the right, and a step is marked done with its result", async () => {
  const tasks = [
    { id: "t1", month: 1, month_name: "October", title: "Assign owners", status: "done", outcome: "All 14 leads assigned", scheduled_time: "2026-10-01T00:00:00Z", review: false },
    { id: "t2", month: 1, month_name: "October", title: "Clear overdue tasks", status: "pending", scheduled_time: "2026-10-01T00:00:00Z", review: false },
    { id: "t3", month: 2, month_name: "November", title: "Validate pricing", status: "pending", scheduled_time: "2026-11-01T00:00:00Z", review: false }];
  const months = [{ month_number: 1, name: "October", theme: "Lead hygiene", goal: "Clean pipeline", kpis: [], initiatives: [] },
    { month_number: 2, name: "November", theme: "Offer validation", goal: "Price test", kpis: [], initiatives: [] }];
  api.get.mockResolvedValue({ data: { scheduled_at: "2026-10-01T00:00:00Z", total: 3, done: 1, tasks } });
  await act(async () => root.render(<PlanBoard strategy={{ scheduled_at: "2026-10-01T00:00:00Z" }} months={months} base="/workspaces/w/sales" revision={0} currency="INR" overview={<p>Overview text</p>} now={new Date("2026-10-15T00:00:00Z")} />));
  await act(async () => {});
  expect(api.get).toHaveBeenCalledWith("/workspaces/w/sales/strategy/tasks");
  const nav = [...container.querySelectorAll('nav[aria-label="Plan sections"] button')];
  expect(nav.map((node) => node.textContent)).toEqual(["Overview1/3", "Month 1 · October1/2", "Month 2 · November0/1"]);
  expect(nav[1].getAttribute("aria-current")).toBe("page");   // the month still in progress opens
  expect([...container.querySelectorAll(".bn-steps .bn-sched-pill")].map((pill) => pill.textContent)).toEqual(["Done", "Due now"]);
  await act(async () => nav[2].click());
  expect(container.querySelector(".bn-month h3").textContent).toBe("Offer validation");
  expect(container.querySelector(".bn-sched-pill").textContent).toBe("Upcoming");
  await act(async () => nav[0].click());
  expect(container.textContent).toContain("Overview text");
  expect(container.textContent).toContain("Scheduled steps1 of 3 done");
  await act(async () => nav[1].click());
  await act(async () => [...container.querySelectorAll(".bn-steps button")].find((node) => node.textContent === "Mark done").click());
  const field = document.querySelector('[role="dialog"] textarea');
  await type(field, "Cleared all 20 overdue tasks");
  await act(async () => field.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w/sales/tasks/t2/complete", { outcome: "Cleared all 20 overdue tasks" });
});
