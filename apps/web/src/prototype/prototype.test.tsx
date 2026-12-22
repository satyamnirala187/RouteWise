import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PrototypeApp from "./PrototypeApp";
import { canGenerate, canIssue, confirmSnap, filterOrders, fixItem, generatePlan, issuePlan, liveSummary, nextAction, orderBlockers, readiness, riderStatus, scenario } from "./model";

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

  it("filters orders by text and status", () => {
    const { orders } = scenario("attention");
    expect(filterOrders(orders, { query: "rw-2011", status: "All" })).toHaveLength(1);
    expect(filterOrders(orders, { query: "", status: "Completed" })).toHaveLength(0);
    expect(filterOrders(orders, { query: "", status: "Pending" })).toHaveLength(orders.length);
  });

  it("describes each rider with one plain status", () => {
    const r = scenario("attention").riders;
    expect(riderStatus(r[0])).toEqual({ text: "Ready", tone: "ok" });
    expect(riderStatus(r[1]).text).toBe("Waiting for destination confirmation");
    expect(riderStatus(r[2]).text).toMatch(/^Invited/);
    expect(riderStatus(r[3])).toEqual({ text: "Deactivated", tone: "bad" });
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
    expect(screen.getByTestId("proto-strip").textContent).toMatch(/prototype/i);
    expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
    for (const [name, heading] of [["Orders", "Orders"], ["Riders", "Riders"], ["Plan", "Plan"], ["Live", "Live"]] as const) {
      fireEvent.click(within(screen.getAllByRole("navigation", { name: "Workspace" })[0]).getByRole("link", { name }));
      expect(screen.getByRole("heading", { name: heading, level: 1 })).toBeTruthy();
      expect(screen.getByRole("main").textContent).not.toMatch(/prototype|simulated|synthetic|today /i);   // no explainer notes in page content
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

  it("keeps Deactivate behind More and asks for confirmation; cancel changes nothing", () => {
    mount("/prototype/riders");
    expect(screen.queryByRole("button", { name: "Deactivate" })).toBeNull();           // secondary actions are hidden until More opens
    const more = screen.getByRole("button", { name: "More actions for Asha" });
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(more, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Deactivate" })).toBeNull();           // Escape closes it
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    expect(screen.getByRole("heading", { name: "Deactivate Asha?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getAllByTestId("rider-row")[0].textContent).toContain("Ready");
    fireEvent.click(screen.getByRole("button", { name: "More actions for Asha" }));
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    expect(screen.queryByText("Asha", { selector: "[data-testid=rider-row] p" })).toBeNull();   // moved out of the main list
    expect(screen.getByTestId("deactivated-list").textContent).toContain("Asha");
    expect(screen.getByTestId("announce").textContent).toContain("Asha deactivated");
  });

  it("shows the fix queue first and shows bulk assignment only after something is selected", () => {
    mount("/prototype/orders");
    expect(within(screen.getByTestId("fix-queue")).getAllByTestId("fix-item")).toHaveLength(4);   // the 4 errors; the warning sits in its own collapsed line
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
    expect(screen.queryByLabelText("Select RW-2001")).toBeNull();        // no checkboxes until you ask to select
    fireEvent.click(screen.getByRole("button", { name: "Select orders" }));
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Select RW-2001"));
    expect(screen.getByTestId("picked-count").textContent).toBe("1 selected");
    expect(screen.getByRole("button", { name: "Assign" }).hasAttribute("disabled")).toBe(true);   // needs a rider first
  });

  it("validates the order editor", () => {
    mount("/prototype/orders");
    fireEvent.click(screen.getByRole("button", { name: "Edit RW-2001" }));
    fireEvent.change(screen.getByLabelText("Contact"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save order" }));
    expect(screen.getByRole("alert").textContent).toContain("10 digits");
  });

  it("rider sample: Completed moves to the next stop, Customer unavailable postpones and can be undone, finishing shows No stops left", () => {
    mount("/prototype/rider");
    const name = () => screen.getByTestId("next-name").textContent;
    expect(name()).toBe("Bhavna Sample");
    expect(screen.getByTestId("next-call").getAttribute("href")).toMatch(/^tel:/);
    expect(screen.getByTestId("next-navigate").getAttribute("href")).toMatch(/google\.com\/maps/);
    fireEvent.click(screen.getByTestId("next-unavailable"));
    expect(name()).toBe("Chirag Sample");
    fireEvent.click(screen.getByRole("button", { name: /return RW-2002 to Pending/ }));
    expect(name()).toBe("Bhavna Sample");                    // back to Pending, so first in route order again
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByTestId("next-completed"));   // Bhavna, Chirag, Divya
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("No stops left");   // Esha stays Postponed
  });

  it("rider sample: the offline line and the update banner show only when asked", () => {
    mount("/prototype/rider");
    expect(screen.queryByText(/Offline · saved route/)).toBeNull();
    expect(screen.queryByTestId("shell-update")).toBeNull();
    fireEvent.click(screen.getByLabelText("Offline"));
    fireEvent.click(screen.getByTestId("show-banner"));
    expect(screen.getByText(/Offline · saved route from 09:30/)).toBeTruthy();
    expect(screen.getByTestId("shell-update")).toBeTruthy();
    expect(screen.getByTestId("rider-body").className).toContain("pb-28");
  });
});
