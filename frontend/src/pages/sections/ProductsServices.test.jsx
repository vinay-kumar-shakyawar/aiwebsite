import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ProductsServices, { priceText } from "./ProductsServices";
import api from "../../lib/api";

let mockWs = { id: "w1", currency: "INR", modules: { agency: true } };
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("react-router-dom", () => ({ Link: ({ children, to, ...props }) => <a href={to} {...props}>{children}</a>, useOutletContext: () => ({ ws: mockWs }) }), { virtual: true });
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const ITEMS = [{ id: "i1", kind: "service", name: "Website redesign", description: "", price: "180000", status: "active", details: { timeline: "6–8 weeks", brochure: "x" } },
  { id: "i2", kind: "product", name: "Starter kit", price: "4500", status: "sold_out", stock_quantity: 0, sku: "KIT-1" }];
let container, root;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (label) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === label);
const type = (node, value) => act(() => { Object.getOwnPropertyDescriptor(node.constructor.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockWs = { id: "w1", currency: "INR", modules: { agency: true } };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/linked") ? { counts: { i1: 12 } } : { items: ITEMS, currency: "INR" } }));
  api.patch.mockResolvedValue({ data: {} }); api.post.mockResolvedValue({ data: {} }); api.delete.mockResolvedValue({ data: { ok: true } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("products show price, timeline, stock and how many leads are linked", async () => {
  await act(async () => root.render(<ProductsServices />));
  await flush();
  expect([...container.querySelectorAll(".ct-head p, .ct-intro")].map((node) => node.textContent)).toEqual(["Add the products and services you sell, and link them to your leads."]);
  expect(container.textContent.toLowerCase()).not.toContain("project");
  expect(container.querySelector("h1")).toBeNull(); // the section name is in the top bar
  const cards = [...container.querySelectorAll(".ct-card")].map((card) => card.textContent);
  expect(cards[0]).toContain("Website redesign");
  expect(cards[0]).toContain("Timeline6–8 weeks");
  expect(cards[0]).toContain("Linked12 leads");
  expect(cards[1]).toContain("Sold out");
  expect(cards[1]).toContain("Stock0 · KIT-1");
  expect(cards[1]).toContain("Linked0 leads");
});

test("a product is added, edited with its other details kept, and deleted after confirming", async () => {
  await act(async () => root.render(<ProductsServices />));
  await flush();
  await act(async () => button("+ Add product").click());
  expect(container.querySelector('[role="dialog"] h2').textContent).toBe("Add product");
  expect(button("Add product")).toBeTruthy();
  type(container.querySelector('[role="dialog"] input'), "Brand identity");
  await act(async () => container.querySelector('[role="dialog"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/catalog", expect.objectContaining({ name: "Brand identity", kind: "service", details: { timeline: "", price_max: "", price_period: "" } }));

  await act(async () => container.querySelector('[aria-label="Edit Website redesign"]').click());
  type(container.querySelector('[role="dialog"] input[placeholder="6–8 weeks"]'), "8 weeks");
  await act(async () => container.querySelector('[role="dialog"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/catalog/i1", expect.objectContaining({ name: "Website redesign", details: { timeline: "8 weeks", brochure: "x", price_max: "", price_period: "" } }));

  window.confirm = jest.fn(() => true);
  await act(async () => container.querySelector('[aria-label="Edit Starter kit"]').click());
  await act(async () => button("Delete").click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/catalog/i2");
  expect(container.textContent).not.toContain("Starter kit");
});

test("the type is Service, Product, Service + Product or Other, and Other needs its own name", async () => {
  await act(async () => root.render(<ProductsServices />));
  await flush();
  await act(async () => button("+ Add product").click());
  const kind = container.querySelector('[role="dialog"] select');
  expect([...kind.options].map((option) => option.textContent)).toEqual(["Service", "Product", "Service + Product", "Other"]);
  const choose = (value) => act(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(kind, value); kind.dispatchEvent(new Event("change", { bubbles: true })); });
  choose("other");
  const custom = container.querySelector('[role="dialog"] input[placeholder^="Course"]');
  expect(custom.required).toBe(true);
  type(container.querySelector('[role="dialog"] input'), "Bootcamp");
  type(custom, "Course");
  await act(async () => container.querySelector('[role="dialog"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/catalog", expect.objectContaining({ kind: "other", details: expect.objectContaining({ custom_type: "Course" }) }));
});

test("an Other item opens with its own type name, and a Service + Product item keeps its type", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/linked") ? { counts: {} } : { items: [
    { id: "o1", kind: "other", name: "Bootcamp", price: "900", status: "active", details: { custom_type: "Course" } },
    { id: "b1", kind: "service_product", name: "Site + hosting", price: "500", status: "active", details: {} }], currency: "INR" } }));
  await act(async () => root.render(<ProductsServices />));
  await flush();
  await act(async () => container.querySelector('[aria-label="Edit Bootcamp"]').click());
  expect(container.querySelector('[role="dialog"] select').value).toBe("other");
  expect(container.querySelector('[role="dialog"] input[placeholder^="Course"]').value).toBe("Course");
  await act(async () => button("Cancel").click());
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === "Edit Site + hosting").click());
  expect(container.querySelector('[role="dialog"] select').value).toBe("service_product");
  await act(async () => container.querySelector('[role="dialog"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/catalog/b1", expect.objectContaining({ kind: "service_product" }));
  expect(api.patch.mock.calls[0][1].details.custom_type).toBeUndefined();
});

test("a business that is neither an agency nor real estate gets Products & services", async () => {
  mockWs = { id: "w1", currency: "INR", modules: {} };
  await act(async () => root.render(<ProductsServices />));
  await flush();
  expect(container.querySelector("h1")).toBeNull(); // the section name is in the top bar
  expect(button("+ Add item")).toBeTruthy();
  expect(container.textContent).toContain("Website redesign");
});

test("a real estate workspace is pointed to Properties", async () => {
  mockWs = { id: "w1", currency: "INR", modules: { real_estate: true } };
  await act(async () => root.render(<ProductsServices />));
  await flush();
  expect(container.querySelector('a[href="/app/w/w1/properties"]')).not.toBeNull();
  expect(api.get).not.toHaveBeenCalled();
});

test("prices read as a range or a repeating price", () => {
  expect(priceText({ price: "180000", details: { price_max: "300000" } }, "INR")).toBe("₹1.8L – ₹3L");
  expect(priceText({ price: "15000", details: { price_period: "month" } }, "INR")).toBe("₹15K / month");
  expect(priceText({ price: "950", details: {} }, "INR")).toBe("₹950");
});
