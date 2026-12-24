import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AgentChat, parseAnswers, writeAnswers } from "./CrewChat";
import api from "../../lib/api";
import { streamAgentChat } from "../../lib/managerAgent";

jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), delete: jest.fn() } }));
jest.mock("../../lib/managerAgent", () => ({ streamAgentChat: jest.fn(() => Promise.resolve()), foldAnswer: (content, event) => event.content || content }));
jest.mock("../../lib/googlePicker", () => ({ pickDriveFile: jest.fn() }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const WS = { id: "w1" };
const AGENT = { id: "a1", name: "Proposal agent", character: "pitch", setup_needed: false, kind: "proposal" };
const QUESTIONS = [
  { question: "What email should go with the proposal?", kind: "email", placeholders: ["{{lead_name}}", "{{product_name}}"] },
  { question: "How many call attempts?", kind: "choice", options: ["1", "2", "3"] },
  { question: "Anything to avoid?", kind: "text" }];
let root, container;
const type = (field, value) => act(async () => {
  Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const button = (text, scope = container) => [...scope.querySelectorAll("button")].find((node) => node.textContent === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.requestAnimationFrame = (callback) => callback();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("answers travel as quoted questions with their answers, and read back the same", () => {
  const text = writeAnswers([{ question: "Which sequence?", answer: "Standard Pipe Gen" }, { question: "Email?", answer: "Subject: Hi\n\nLine one\nLine two" }]);
  expect(text).toBe("> Which sequence?\nStandard Pipe Gen\n\n> Email?\nSubject: Hi\n\nLine one\nLine two");
  expect(parseAnswers(text)).toEqual([{ question: "Which sequence?", answer: "Standard Pipe Gen" }, { question: "Email?", answer: "Subject: Hi\n\nLine one\nLine two" }]);
  expect(parseAnswers("Just a normal message")).toBeNull();
});

test("the agent's questions show as a form: an email editor with placeholders, choices and text, sent as one reply", async () => {
  api.get.mockResolvedValue({ data: { log: [{ role: "user", content: "Set up a proposal automation" },
    { role: "assistant", content: "A few details first.", questions: QUESTIONS }] } });
  await act(async () => root.render(<AgentChat ws={WS} agent={AGENT} google={{}} onGoogle={jest.fn()} onChanged={jest.fn()} />));
  const form = container.querySelector('form[aria-label="Questions from the agent"]');
  expect([...form.querySelectorAll("legend")].map((node) => node.textContent)).toEqual(QUESTIONS.map((item) => item.question));
  expect(button("Send answers", form).disabled).toBe(true);

  await type(form.querySelector('[aria-label="What email should go with the proposal?: subject"]'), "Your proposal");
  const body = form.querySelector('[aria-label="What email should go with the proposal?: body"]');
  await type(body, "Hi ,\n\nPlease find it attached.");
  body.focus(); body.setSelectionRange(3, 3);
  await act(async () => button("{{lead_name}}", form).click());
  expect(body.value).toBe("Hi {{lead_name}},\n\nPlease find it attached.");
  await act(async () => button("2", form).click());
  expect(form.querySelector('[role="radio"][aria-checked="true"]').textContent).toBe("2");
  expect(form.textContent).toContain("2 of 3 answered");

  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(streamAgentChat.mock.calls[0][2]).toBe("> What email should go with the proposal?\nSubject: Your proposal\n\nHi {{lead_name}},\n\nPlease find it attached.\n\n"
    + "> How many call attempts?\n2\n\n> Anything to avoid?\nNo answer");
});

test("sent answers show each question quoted above its answer, folding a long set behind Show more", async () => {
  const sent = writeAnswers([{ question: "Which sequence's leads?", answer: "Standard Pipe Gen" }, { question: "How long after the last email?", answer: "3 days" },
    { question: "Anything else?", answer: "No" }]);
  api.get.mockResolvedValue({ data: { log: [{ role: "user", content: sent }, { role: "assistant", content: "Thanks, setting it up." }] } });
  await act(async () => root.render(<AgentChat ws={WS} agent={AGENT} google={{}} onGoogle={jest.fn()} onChanged={jest.fn()} />));
  const card = container.querySelector(".cr-qa");
  expect([...card.querySelectorAll("blockquote")].map((node) => node.textContent)).toEqual(["Which sequence's leads?", "How long after the last email?"]);
  expect([...card.querySelectorAll(".cr-qa-pair p")].map((node) => node.textContent)).toEqual(["Standard Pipe Gen", "3 days"]);
  await act(async () => button("Show more⌄", card).click());
  expect(card.querySelectorAll("blockquote").length).toBe(3);
  expect(container.querySelector('form[aria-label="Questions from the agent"]')).toBeNull();   // no open questions
});

test("an email answer can carry files from the library or a new upload, sent as attachment references", async () => {
  const FILE = "a".repeat(24), NEW = "b".repeat(24);
  api.get.mockImplementation((url) => Promise.resolve(url === "/workspaces/w1/email-files"
    ? { data: { files: [{ id: FILE, name: "Brochure.pdf", size: 52000 }] } }
    : { data: { log: [{ role: "assistant", content: "Which email?", questions: [QUESTIONS[0]] }] } }));
  api.post.mockResolvedValue({ data: { file: { id: NEW, name: "Prices.xlsx", size: 2048 } } });
  await act(async () => root.render(<AgentChat ws={WS} agent={AGENT} google={{}} onGoogle={jest.fn()} onChanged={jest.fn()} />));
  const form = container.querySelector('form[aria-label="Questions from the agent"]');
  await type(form.querySelector('[aria-label="What email should go with the proposal?: body"]'), "Attached.");
  await act(async () => button("Attach a file", form).click());
  await act(async () => [...form.querySelectorAll('[role="dialog"] button')].find((node) => node.textContent.includes("Brochure.pdf")).click());
  await act(async () => button("Attach a file", form).click());
  const input = form.querySelector('input[type="file"]');
  Object.defineProperty(input, "files", { value: [new File(["x"], "Prices.xlsx")] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  expect(api.post.mock.calls[0][0]).toBe("/workspaces/w1/email-files");
  expect([...form.querySelectorAll('[aria-label="Attached files"] li')].map((node) => node.textContent)).toEqual(["Brochure.pdf", "Prices.xlsx"]);
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(streamAgentChat.mock.calls[0][2]).toBe(`> What email should go with the proposal?\nAttached.\n\nAttachments: Brochure.pdf [file:${FILE}], Prices.xlsx [file:${NEW}]`);
});
