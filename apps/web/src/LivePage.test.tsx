import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import LivePage, { REFRESH_MS } from "./pages/LivePage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); Object.defineProperty(document, "hidden", { configurable: true, value: false }); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const ROUNDS = [{ id: "a", name: "R2", label: "Today · Evening", created_at: "", orders: 6, needs_pin: 0 }, { id: "b", name: "R1", label: "Yesterday · Morning", created_at: "", orders: 2, needs_pin: 0 }];
const live = (id: string, over: object = {}) => ({
  generated_at: "2026-10-13T09:00:00+00:00", round: { id, label: id === "a" ? "Today · Evening" : "Yesterday · Morning" },
  totals: id === "a" ? { orders: 6, completed: 4, pending: 1, not_delivered: 0 } : { orders: 2, completed: 2, pending: 0, not_delivered: 0 },
  riders: id === "a" ? [{ id: "r1", name: "Asha", done: 3, total: 3, state: "complete", picked_up: "14:02" }, { id: "r2", name: "Rohan", done: 1, total: 3, state: "delivering", picked_up: null }]
    : [{ id: "r1", name: "Asha", done: 2, total: 2, state: "complete" }],
  attention: id === "a" ? [{ code: "postponed", rider: "Rohan", count: 1 }, { code: "stale_route", rider: null, count: null }] : [],
  photos: id === "a" ? [{ id: "o1", order_code: "RW-1", rider: "Asha", photo: { time: "14:20", lat: 28.6951, lng: 77.21475, accuracy_m: 11.6 } }] : [], ...over,
});
const calls: string[] = [];
function stub(liveResponse: (url: string) => Promise<Response> = (u) => json(200, live(u.includes("/b/") ? "b" : "a"))) {
  calls.length = 0;
  vi.stubGlobal("fetch", (url: string) => { calls.push(url); return url === "/api/admin/rounds" ? json(200, ROUNDS) : liveResponse(url); });
}
const open = (onUnauthorized = () => {}) => render(<MemoryRouter><LivePage onUnauthorized={onUnauthorized} /></MemoryRouter>);
const liveCalls = () => calls.filter((c) => c.endsWith("/live")).length;

describe("Live page", () => {
  it("shows the newest round's counts, riders and attention, and can switch rounds", async () => {
    stub();
    open();
    expect(await screen.findByText("4 / 6")).toBeTruthy();
    expect(calls).toContain("/api/admin/rounds/a/live");                          // defaults to the latest round
    expect(screen.getByText("Updated 14:30 · Auto-refresh on")).toBeTruthy();      // generated_at in IST
    expect(within(screen.getByTestId("live-riders")).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Asha3 / 3Route completePicked up 14:02", "Rohan1 / 3DeliveringNot picked up"]);
    const photo = within(screen.getByTestId("live-photos"));
    expect(photo.getByRole("listitem").textContent).toBe("RW-1 Asha14:2028.6951, 77.2147 ±12 m");
    expect(photo.getByRole("img").getAttribute("src")).toBe("/api/admin/orders/o1/photo");
    expect(photo.getByText(/^28/).closest("a")!.getAttribute("href")).toBe("https://www.google.com/maps/search/?api=1&query=28.695100%2C77.214750");
    expect(within(screen.getByTestId("attention")).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Rohan: 1 postponed", "Saved routes are out of date"]);
    fireEvent.change(screen.getByLabelText("Round"), { target: { value: "b" } });
    expect(await screen.findByText("Nothing stuck")).toBeTruthy();
    expect(screen.queryByText("4 / 6")).toBeNull();
    expect(screen.queryByTestId("live-photos")).toBeNull();
    expect(screen.getByText("All deliveries completed.")).toBeTruthy();
  });

  it("a closed order is counted as not delivered, and the round is never called fully delivered", async () => {
    stub(() => json(200, live("a", { totals: { orders: 3, completed: 2, pending: 0, not_delivered: 1 }, attention: [], riders: [{ id: "r1", name: "Asha", done: 2, total: 3, state: "complete" }] })));
    open();
    expect(await screen.findByText("1 not delivered")).toBeTruthy();
    expect(screen.getByText("2 / 3", { selector: "p" })).toBeTruthy();
    expect(screen.getByText("Nothing stuck")).toBeTruthy();
    expect(screen.queryByText("All deliveries completed.")).toBeNull();
  });

  it("a failed refresh keeps the last good numbers and shows an amber offline label with their time", async () => {
    let fail = false;
    stub(() => (fail ? json(500, { detail: "boom" }) : json(200, live("a"))));
    open();
    await screen.findByText("4 / 6");
    fail = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(await screen.findByText("Offline · showing 14:30")).toBeTruthy();
    expect(screen.getByText("4 / 6")).toBeTruthy();                               // last good data stays
    expect(screen.queryByRole("alert")).toBeNull();
    fail = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(await screen.findByText("Updated 14:30 · Auto-refresh on")).toBeTruthy();   // recovers on the next good refresh
  });

  it("refreshes on a timer while visible and pauses while the tab is hidden", async () => {
    stub();
    open();
    await screen.findByText("4 / 6");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    cleanup();
    open();
    await waitFor(() => expect(liveCalls()).toBe(2));                              // first render, then the re-mounted one
    const before = liveCalls();
    act(() => { vi.advanceTimersByTime(REFRESH_MS); });
    expect(liveCalls()).toBe(before + 1);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    act(() => { vi.advanceTimersByTime(REFRESH_MS * 3); });
    expect(liveCalls()).toBe(before + 1);                                          // nothing while hidden
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(liveCalls()).toBe(before + 2);                                          // catches up when it is back
  });

  it("a first load that fails shows a short error with Try again, and 401 hands over to sign-in", async () => {
    stub(() => json(500, { detail: "boom" }));
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    cleanup();
    const out = vi.fn();
    stub(() => json(401, { detail: "no" }));
    open(out);
    await waitFor(() => expect(out).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
