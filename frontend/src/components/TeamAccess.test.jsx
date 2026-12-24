import React, { act } from "react";
import { createRoot } from "react-dom/client";
import TeamAccess from "./TeamAccess";
import api from "../lib/api";

const WS = { id: "w1", name: "Website leads" };
jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell", email: "sarah@example.com" } }) }));
jest.mock("./SalesTeam", () => () => <div data-testid="team-manager" />);

const DATA = {
  "/workspaces/w1/crm/sales-team": { items: [{ id: "p1", name: "Ravi Menon", role: "sales_agent", active: true }, { id: "p2", name: "Kavya Iyer", role: "channel_partner", active: true }, { id: "p3", name: "Old Hand", role: "sales_agent", active: false }] },
  "/workspaces/w1/members": { items: [{ id: "m1", sales_person_id: "p1", active: true }], invitations: [{ id: "i1", sales_person_id: "p2" }] },
};
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent === text);
let root, container;
const flush = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: DATA[url] }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("Team & Access shows each person, who sees what, and the seats", async () => {
  await act(async () => root.render(<TeamAccess ws={WS} plan={{ limits: { team: 3 }, usage: { team: 2 } }} />));
  await flush();
  expect(container.querySelector("h2").textContent).toBe("Team & Access");
  expect(container.textContent).toContain("2 of 3 seats used");
  expect([...container.querySelectorAll(".st-people tbody tr")].map((row) => row.textContent)).toEqual([
    "Sarah MitchellOwnerAll leadsOwner", "Ravi MenonSales AgentLeads assigned to themActive", "Kavya IyerChannel PartnerLeads they introducedInvite sent", "Old HandSales AgentLeads assigned to themInactive"]);
  await act(async () => button("Manage Team").click());
  expect(document.querySelector('[role="dialog"]').getAttribute("aria-label")).toBe("Manage Team");
  expect(document.querySelector('[data-testid="team-manager"]')).not.toBeNull();
});

test("Create Invite Link asks for the person and email, then shows the link to copy", async () => {
  api.post.mockResolvedValue({ data: { invite_path: "/join/abc123" } });
  await act(async () => root.render(<TeamAccess ws={WS} />));
  await flush();
  await act(async () => button("Create Invite Link").click());
  const person = document.querySelector('[aria-label="Person to invite"]');
  expect([...person.options].map((option) => option.getAttribute("label"))).toEqual(["Choose a person", "Kavya Iyer (Channel Partner)"]);
  await act(async () => { person.value = "p2"; person.dispatchEvent(new Event("change", { bubbles: true })); });
  const email = document.querySelector('[aria-label="Their login email"]');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(email, "kavya@example.com"); email.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => document.querySelector('form[role="dialog"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/members/invite", { sales_person_id: "p2", email: "kavya@example.com" });
  expect(document.querySelector('[aria-label="Invite link"]').value).toBe(`${window.location.origin}/join/abc123`);
});
