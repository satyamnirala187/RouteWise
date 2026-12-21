import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PrototypeApp from "./PrototypeApp";
import { canGenerate, canIssue, confirmSnap, filterOrders, fixItem, generatePlan, issuePlan, liveSummary, nextAction, orderBlockers, readiness, scenario } from "./model";

afterEach(cleanup);

describe("prototype model", () => {
  it("blocks planning until every order, rider and destination is fixed, and points at the next fix", () => {
    let s = scenario("attention");
    expect(canGenerate(s)).toBe(false);
    expect(nextAction(s)).toMatchObject({ tab: "orders" });
    s = generatePlan(s);
    expect(s.plan.state).toBe("none");                      // refused while blocked
    for (const f of s.fixQueue.filter((x) => x.severity === "error")) s = fixItem(s, f.id);
    expect(orderBlockers(s)).toBe(0);
    expect(nextAction(s).tab).toBe("riders");                // riders come next
  });

  it("needs every pin snap over the limit confirmed before the plan can be issued", () => {
    let s = generatePlan(scenario("ready"));
    expect(s.plan.state).toBe("ready");
    expect(s.plan.snaps.length).toBeGreaterThan(0);
    expect(canIssue(s)).toBe(false);
    expect(issuePlan(s).plan.state).toBe("ready");           // still refused
    for (const x of s.plan.snaps) s = confirmSnap(s, x.orderCode);
    expect(issuePlan(s).plan.state).toBe("issued");
  });

  it("marks an issued plan out of date when a fix changes the orders", () => {
    const s = scenario("issued");
    expect(readiness(s).find((c) => c.id === "plan")?.status).toBe("done");
    const changed = fixItem({ ...s, fixQueue: [{ id: "x", row: 9, name: "Late row", severity: "error", imported: false, message: "m" }] }, "x");
    expect(changed.plan.state).toBe("out_of_date");
    expect(nextAction(changed).kind).toBe("reoptimize");
  });

  it("lists exceptions first and never lets completed work hide them", () => {
    const live = liveSummary(scenario("issued"));
    expect(live.exceptions.length).toBeGreaterThanOrEqual(3);          // two postponed orders + one silent rider
    expect(live.exceptions[0].id.startsWith("idle-")).toBe(true);
    expect(live.riders[0].idle).toBe(true);                             // the silent rider sorts above riders who finished more
    expect(live.completed + live.pending + live.postponed).toBe(live.total);
  });

  it("filters orders by text, status and attention", () => {
    const { orders } = scenario("attention");
    expect(filterOrders(orders, { query: "rw-2011", status: "All", attention: false })).toHaveLength(1);
    expect(filterOrders(orders, { query: "", status: "All", attention: true }).every((o) => o.pin !== "ok" || o.samePinWith)).toBe(true);
    expect(filterOrders(orders, { query: "", status: "Completed", attention: false })).toHaveLength(0);
  });
});

describe("prototype workspace", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
  });
  afterEach(() => vi.unstubAllGlobals());
  const mount = (path = "/prototype/overview") => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/prototype/*" element={<PrototypeApp />} /></Routes></MemoryRouter>);

  it("opens on the overview, shows the prototype label and moves through every tab", () => {
    mount();
    expect(screen.getByTestId("proto-strip").textContent).toContain("PROTOTYPE");
    expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
    for (const [name, heading] of [["Orders", "Orders"], ["Riders", "Riders"], ["Plan", "Plan"], ["Live", "Live"]] as const) {
      fireEvent.click(within(screen.getAllByRole("navigation", { name: "Workspace" })[0]).getByRole("link", { name }));
      expect(screen.getByRole("heading", { name: heading, level: 1 })).toBeTruthy();
    }
  });

  it("takes the contextual primary action from the top bar", () => {
    mount();
    expect(screen.getByTestId("primary-action").textContent).toMatch(/^Fix 4 orders$/);
    fireEvent.click(screen.getByTestId("primary-action"));
    expect(screen.getByRole("heading", { name: "Orders", level: 1 })).toBeTruthy();
  });

  it("offers no primary action that only opens the screen you are on", () => {
    mount("/prototype/overview");
    fireEvent.change(screen.getByLabelText("Prototype scenario"), { target: { value: "issued" } });
    expect(screen.getByTestId("primary-action").textContent).toBe("Open live view");
    fireEvent.click(screen.getByTestId("primary-action"));
    expect(screen.queryByTestId("primary-action")).toBeNull();
  });

  it("renames the round in prototype state and refuses an empty name", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Rename round" }));
    const box = screen.getByLabelText("Round name");
    fireEvent.change(box, { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(screen.getByRole("alert").textContent).toContain("needs a name");
    fireEvent.change(box, { target: { value: "Monday batch" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(screen.getByTestId("round-name").textContent).toBe("Monday batch");
  });

  it("asks for confirmation before a rider is deactivated and changes nothing on cancel", () => {
    mount("/prototype/riders");
    fireEvent.click(screen.getByRole("button", { name: "Deactivate Asha" }));
    expect(screen.getByRole("heading", { name: "Deactivate Asha?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(within(screen.getAllByTestId("rider-row")[0]).getByText("Active")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deactivate Asha" }));
    fireEvent.click(screen.getByRole("button", { name: "Deactivate (prototype)" }));
    expect(within(screen.getAllByTestId("rider-row")[0]).getByText("Deactivated")).toBeTruthy();
    expect(screen.getByTestId("announce").textContent).toContain("No account was changed");
  });

  it("validates the order editor and keeps the rows in the fix queue until fixed", () => {
    mount("/prototype/orders");
    expect(screen.getAllByTestId("fix-item").length).toBe(5);
    fireEvent.click(screen.getByRole("button", { name: "Edit RW-2001" }));
    fireEvent.change(screen.getByLabelText("Contact"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save order" }));
    expect(screen.getByRole("alert").textContent).toContain("10 digits");
  });
});
