import React, { act } from "react";
import { createRoot } from "react-dom/client";
import CrmScoring from "./CrmScoring";
import CrmPlaybook from "./CrmPlaybook";
import api from "../../../lib/api";

jest.mock("../../../lib/api", () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn(), post: jest.fn() }, formatError: (value) => String(value) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const BASE = "/workspaces/workspace/crm";
const criteria = {
  criteria: [{ key: "need", label: "Real need", want: "Has a need", how: "Ask why", weight: 60, must_have: true },
    { key: "budget", label: "Can afford it", want: "Can pay", how: "Ask about plans", weight: 40, must_have: false }],
  engagement_weight: 15, thresholds: { qualified: 70, more_info: 40 }, source: "template",
};
const scenario = {
  id: "s1", stage: "new", situation: "entered", title: "Qualify the new lead", objective: "Find out the need", talking_points: ["Why they enquired"],
  assess_criteria: true, outputs: [],
  outcomes: [{ key: "qualified", label: "Good fit", when: "", kind: "advance", move_to: "ai_qualified", notify: false },
    { key: "not_interested", label: "Not interested", when: "", kind: "lost", move_to: "", notify: false }],
};
const overview = { enabled: false, criteria, criteria_saved: false, playbook: { scenarios: [scenario] }, playbook_saved: false,
  stages: [{ key: "new", label: "New" }, { key: "ai_qualified", label: "AI qualified" }, { key: "meeting", label: "Meeting" }, { key: "lost", label: "Lost" }] };

let container, root;
const button = (text) => [...container.querySelectorAll("button")].find((item) => item.textContent === text);
const change = async (element, value) => act(async () => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set;
  setter.call(element, value); element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: overview });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("scoring: the owner describes a good lead, the AI drafts criteria, and they are saved only on Save", async () => {
  const drafted = { ...criteria, criteria: [{ key: "agency_owner", label: "Agency owner", want: "Runs an agency for 2+ years", how: "Ask how long they have run it", weight: 100, must_have: true }] };
  api.post.mockResolvedValue({ data: { reply: "Is a new agency ever a fit?", draft: drafted, done: false } });
  api.put.mockImplementation(async (_url, body) => ({ data: { criteria: body } }));
  await act(async () => root.render(<CrmScoring base={BASE} />));
  expect(container.textContent).toContain("You are using the standard criteria");
  expect(container.querySelector('[aria-label="Criterion 1 name"]').value).toBe("Real need");
  await change(container.querySelector('[aria-label="Describe your ideal lead"]'), "Agency owners, not new, can invest 50k");
  await act(async () => button("Send").click());
  expect(api.post).toHaveBeenCalledWith(`${BASE}/ai-salesperson/criteria/chat`, expect.objectContaining({ messages: [{ role: "owner", content: "Agency owners, not new, can invest 50k" }] }));
  expect(container.textContent).toContain("Is a new agency ever a fit?");
  expect(container.querySelector('[aria-label="Criterion 1 name"]').value).toBe("Agency owner");
  expect(api.put).not.toHaveBeenCalled();
  await act(async () => button("Save criteria").click());
  expect(api.put).toHaveBeenCalledWith(`${BASE}/ai-salesperson/criteria`, expect.objectContaining({ criteria: [expect.objectContaining({ label: "Agency owner", must_have: true })] }));
  expect(container.textContent).not.toContain("You are using the standard criteria");
});

test("playbook: switch the AI salesperson on and change where an outcome moves the lead", async () => {
  api.put.mockImplementation(async (url, body) => url.endsWith("/enabled") ? { data: body } : { data: { playbook: body } });
  await act(async () => root.render(<CrmPlaybook base={BASE} />));
  expect(container.textContent).toContain("Off: AI calls qualify leads as before");
  await act(async () => container.querySelector('[aria-label="AI salesperson on"]').click());
  expect(api.put).toHaveBeenCalledWith(`${BASE}/ai-salesperson/enabled`, { enabled: true });
  expect(container.textContent).toContain("Every AI call follows the scenario");
  await change(container.querySelector('[aria-label="Scenario 1 outcome 1 stage"]'), "meeting");
  await act(async () => button("Save playbook").click());
  expect(api.put).toHaveBeenLastCalledWith(`${BASE}/ai-salesperson/playbook`, { scenarios: [expect.objectContaining({ outcomes: expect.arrayContaining([expect.objectContaining({ key: "qualified", move_to: "meeting" })]) })] });
});

test("playbook: a change described in chat replaces the draft and is not saved by itself", async () => {
  const changed = { ...scenario, title: "Qualify and book a site visit" };
  api.post.mockResolvedValue({ data: { reply: "Now it books a site visit.", playbook: { scenarios: [changed] } } });
  await act(async () => root.render(<CrmPlaybook base={BASE} />));
  await change(container.querySelector('[aria-label="Describe a change to the playbook"]'), "book a site visit after qualifying");
  await act(async () => button("Change").click());
  expect(api.post).toHaveBeenCalledWith(`${BASE}/ai-salesperson/playbook/chat`, { instruction: "book a site visit after qualifying", playbook: { scenarios: [scenario] } });
  expect(container.textContent).toContain("Now it books a site visit.");
  expect(container.querySelector('[aria-label="Scenario 1 title"]').value).toBe("Qualify and book a site visit");
  expect(container.textContent).toContain("You have unsaved changes.");
  expect(api.put).not.toHaveBeenCalled();
});
