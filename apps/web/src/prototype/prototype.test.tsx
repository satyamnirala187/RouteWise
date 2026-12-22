// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PrototypeApp from "./PrototypeApp";
import { fixCount, HISTORY_LIMIT, importOrders, issuePlan, listedRounds, liveSummary, makePlan, maskPhone, nextStop, primary, empty, ROUNDS, routeOf, savePin, scenario, searchRound, setStatus, subtitle } from "./model";

afterEach(cleanup);

describe("prototype model", () => {
  it("moves the one Prepare action through the journey and pluralises the fix count", () => {
    let s = empty();
    expect(primary(s).label).toBe("Import orders");
    s = importOrders(s);
    expect(primary(s).label).toBe("Fix 1 order");
    expect(subtitle(s)).toBe("6 orders · 2 riders · Plan not made");
    s = savePin(s, "o2");
    expect(primary(s).label).toBe("Make plan");
    s = makePlan(s);
    expect(primary(s).label).toBe("Issue routes");
    expect(primary(issuePlan(s)).label).toBe("Open Live");
    expect(primary({ ...importOrders(empty()), orders: importOrders(empty()).orders.map((o) => ({ ...o, pin: "fix" as const })) }).label).toBe("Fix 6 orders");
  });

  it("will not make a plan while a pin needs fixing, and splits stops three and three", () => {
    const s = importOrders(empty());
    expect(fixCount(s)).toBe(1);
    expect(makePlan(s).plan).toBe("none");
    const p = makePlan(savePin(s, "o2"));
    expect(routeOf(p, "Asha").map((o) => o.name)).toEqual(["Ananya Sharma", "Rahul Verma", "Priya Singh"]);
    expect(routeOf(p, "Rohan").map((o) => o.seq)).toEqual([1, 2, 3]);
    expect(issuePlan(s).plan).toBe("none");   // only a ready plan can be issued
  });

  it("next stop: Pending first in route order; a Postponed stop returns only after every Pending one", () => {
    let s = scenario("issued");
    const asha = () => routeOf(s, "Asha");
    expect(nextStop(asha())?.order.name).toBe("Ananya Sharma");
    s = setStatus(s, "o1", "Completed", "18:12");
    s = setStatus(s, "o2", "Postponed", "");
    expect(nextStop(asha())).toMatchObject({ returning: false, order: { name: "Priya Singh" } });
    s = setStatus(s, "o3", "Completed", "18:31");
    expect(nextStop(asha())).toMatchObject({ returning: true, order: { name: "Rahul Verma" } });
    s = setStatus(s, "o2", "Completed", "18:40");
    expect(nextStop(asha())).toBeNull();
  });

  it("live: exceptions come first, riders out are listed only when nothing is wrong, complete says Nothing stuck", () => {
    const prog = liveSummary(scenario("progress"));
    expect(prog).toMatchObject({ completed: 4, total: 6, pending: 2, attention: 0 });
    expect(prog.lines).toEqual([{ tone: "blue", text: "Rohan delivering" }]);
    expect(prog.riders.map((r) => r.label)).toEqual(["Route complete", "Delivering"]);
    const stuck = liveSummary(setStatus(scenario("progress"), "o5", "Postponed", ""));
    expect(stuck.attention).toBe(1);
    expect(stuck.lines[0]).toEqual({ tone: "amber", text: "Sana Khan postponed" });
    const done = liveSummary(scenario("complete"));
    expect(done).toMatchObject({ completed: 6, pending: 0, detail: "All deliveries completed." });
    expect(done.lines).toEqual([{ tone: "green", text: "Nothing stuck" }]);
  });

  it("history lists only the last 15 rounds and search matches customer, rider or date", () => {
    expect(ROUNDS.length).toBeGreaterThan(HISTORY_LIMIT);
    expect(listedRounds()).toHaveLength(15);
    const r = ROUNDS[0];
    expect(searchRound(r, "")).toHaveLength(6);
    expect(searchRound(r, "rahul")?.map((d) => d.name)).toEqual(["Rahul Verma"]);
    expect(searchRound(r, "ROHAN")).toHaveLength(3);
    expect(searchRound(r, "22 dec")).toHaveLength(6);      // a date match keeps the whole round
    expect(searchRound(r, "zzz")).toBeNull();
  });

  it("masks the phone number like the reference", () => expect(maskPhone("9810000001")).toBe("98XXX XXXXX"));
});

describe("prototype UI", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
  });
  const mount = (path = "/prototype/prepare") => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/prototype/*" element={<PrototypeApp />} /></Routes></MemoryRouter>);
  const primaryBtn = () => screen.getByTestId("primary-action");
  const pick = (v: string) => fireEvent.change(screen.getByLabelText("Prototype state"), { target: { value: v } });

  it("has exactly Prepare, Live and History in the navigation and no Overview", () => {
    mount();
    const nav = screen.getAllByRole("navigation", { name: "Workspace" })[0];
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Prepare", "Live", "History"]);
    expect(screen.queryByText("Overview")).toBeNull();
  });

  it("walks Prepare: import, one Fix pin with a drawer, make plan, issue routes, open Live", () => {
    mount();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Prepare the round.");
    fireEvent.click(primaryBtn());                                        // Import orders -> sheet
    fireEvent.click(screen.getByRole("button", { name: "Import 6" }));
    expect(primaryBtn().textContent).toBe("Fix 1 order");
    expect(screen.getAllByTestId("order-row")).toHaveLength(6);
    fireEvent.click(primaryBtn());                                        // drawer
    const save = screen.getByRole("button", { name: "Save pin" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);                                      // not confirmed until the pin is moved
    fireEvent.keyDown(screen.getByRole("application"), { key: "ArrowRight" });
    expect(screen.getByText("Pin confirmed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save pin" }));
    expect(primaryBtn().textContent).toBe("Make plan");
    fireEvent.click(primaryBtn());
    expect(screen.getByRole("region", { name: "Asha's route" })).toBeTruthy();
    expect(primaryBtn().textContent).toBe("Issue routes");
    fireEvent.click(primaryBtn());
    expect(screen.getAllByText("Route issued")).toHaveLength(2);
    expect(primaryBtn().textContent).toBe("Open Live");
    fireEvent.click(primaryBtn());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Live round.");
  });

  it("Esc (close) leaves the order unchanged", () => {
    mount();
    pick("fix");
    fireEvent.click(screen.getByRole("button", { name: "Fix pin, Rahul Verma" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(primaryBtn().textContent).toBe("Fix 1 order");
  });

  it("History: shows 15 rounds, selecting changes the deliveries, search filters", () => {
    mount("/prototype/history");
    expect(within(screen.getByTestId("rounds")).getAllByRole("button")).toHaveLength(15);
    fireEvent.click(screen.getByRole("button", { name: /Yesterday · Evening/ }));
    expect(screen.getByRole("heading", { name: "Yesterday · Evening" })).toBeTruthy();
    expect(screen.getByText("19 / 21 completed")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search customer, rider or date"), { target: { value: "zzz" } });
    expect(screen.getByText("No rounds match.")).toBeTruthy();
  });

  it("Live shows the offline state with its time, never a live impression", () => {
    mount("/prototype/live");
    pick("stale");
    expect(screen.getByText("Offline · showing 12:14")).toBeTruthy();
    expect(screen.queryByText(/Auto-refresh on/)).toBeNull();
  });

  describe("rider screen", () => {
    it("Completed advances; Customer unavailable postpones with a polite toast and the stop returns; route complete at the end", () => {
      vi.useFakeTimers();
      mount();
      pick("issued");
      fireEvent.click(screen.getByRole("link", { name: "Rider screen" }));
      expect(screen.getByTestId("next-name").textContent).toBe("Ananya Sharma");
      expect(screen.getByText("Next stop · 1 of 3")).toBeTruthy();
      expect(screen.getByText("Phone 98XXX XXXXX")).toBeTruthy();
      const labels = ["Navigate", "Call", "Completed", "Customer unavailable"];
      const order = [...screen.getByTestId("next-customer").parentElement!.querySelectorAll("a,button")].map((e) => e.textContent).filter((t) => labels.includes(t!));
      expect(order).toEqual(labels);                                        // fixed action order
      fireEvent.click(screen.getByTestId("next-completed"));
      expect(screen.getByTestId("next-name").textContent).toBe("Rahul Verma");
      fireEvent.click(screen.getByTestId("next-unavailable"));
      expect(screen.getAllByRole("status").some((e) => e.textContent === "Postponed · will return" && e.getAttribute("aria-live") === "polite")).toBe(true);
      act(() => { vi.advanceTimersByTime(3000); });
      expect(screen.queryByText("Postponed · will return")).toBeNull();     // dismisses itself
      expect(screen.getByTestId("next-name").textContent).toBe("Priya Singh");
      expect(screen.getByText("Next stop · 2 of 3")).toBeTruthy();
      fireEvent.click(screen.getByTestId("next-completed"));
      expect(screen.getByText("Return stop")).toBeTruthy();
      expect(screen.getByText("Postponed earlier")).toBeTruthy();
      expect((screen.getByTestId("next-unavailable") as HTMLButtonElement).disabled).toBe(true);   // a returning stop cannot be postponed again
      fireEvent.click(screen.getByTestId("next-completed"));
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Route complete");
      expect(screen.getByText("3 / 3 delivered")).toBeTruthy();
      vi.useRealTimers();
    });

    it("offline shows the saved-route status and counts queued actions until back online", () => {
      mount();
      pick("issued");
      fireEvent.click(screen.getByRole("link", { name: "Rider screen" }));
      fireEvent.click(screen.getByLabelText("Offline"));
      expect(screen.getByText("Offline · saved route from 09:30")).toBeTruthy();
      fireEvent.click(screen.getByTestId("next-completed"));
      expect(screen.getByText("Offline · saved route from 09:30 · 1 queued")).toBeTruthy();
      fireEvent.click(screen.getByLabelText("Offline"));
      expect(screen.getByText("Online")).toBeTruthy();
    });
  });
});
