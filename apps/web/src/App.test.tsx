import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { SESSION_CHECK_TIMEOUT_MS, setCsrfToken } from "./api";
import { update } from "./offline/queue";
import { MAX_AGE_MS, readRoute, type SavedRoute } from "./offline/snapshot";

vi.mock("./offline/snapshot", async (original) => ({ ...await original<typeof import("./offline/snapshot")>(), readRoute: vi.fn(async () => null) }));   // jsdom has no IndexedDB; the real one is tested in the browser

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
beforeEach(() => { setCsrfToken(null); vi.mocked(readRoute).mockReset().mockResolvedValue(null); localStorage.clear(); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls: string[] = [];
const stub = (impl: (url: string, init?: RequestInit) => Promise<Response>) => {
  calls.length = 0;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => { calls.push(url); return impl(url, init); });
};
const mount = () => render(<MemoryRouter initialEntries={["/rider"]}><App /></MemoryRouter>);
const connectScreen = () => screen.findByRole("heading", { name: "Connect to load your deliveries" });
const notSignedOutShown = () => expect(screen.queryByRole("button", { name: "Log in" })).toBeNull();

describe("starting the app", () => {
  it("shows the sign-in page only when the server says 401", async () => {
    stub(() => json(401, { detail: "Not signed in" }));
    mount();
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
    expect(screen.queryByTestId("connect-screen")).toBeNull();
  });

  it.each([
    ["no connection (the request fails)", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a server error", () => json(500, { detail: "boom" })],
    ["a bad gateway page that is not JSON", () => Promise.resolve(new Response("<html>502</html>", { status: 200 }))],
    ["a 503 while the server restarts", () => json(503, { detail: "unavailable" })],
  ])("shows 'Connect to load your deliveries' for %s, and does not treat it as a sign-out", async (_name, answer) => {
    stub(answer);
    mount();
    await connectScreen();
    expect(screen.getByText(/You have not been signed out/)).toBeTruthy();
    expect(screen.getByText(/not saved on this device/)).toBeTruthy();   // no claim that deliveries are available offline
    notSignedOutShown();
    expect(calls).toEqual(["/api/auth/session"]);   // nothing else was asked, in particular no logout
  });

  it("gives up on a hung session check after the timeout and says it could not connect", async () => {
    vi.useFakeTimers();
    stub((_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))));
    mount();
    expect(screen.queryByTestId("connect-screen")).toBeNull();   // still checking
    await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_CHECK_TIMEOUT_MS); });
    expect(screen.getByTestId("connect-screen")).toBeTruthy();
    notSignedOutShown();
  });

  it("'Try again' asks the server again, and a real 401 then shows the sign-in page", async () => {
    let n = 0;
    stub(() => (n++ === 0 ? Promise.reject(new TypeError("Failed to fetch")) : json(401, { detail: "Session expired; sign in again" })));
    mount();
    await connectScreen();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
    expect(screen.queryByTestId("connect-screen")).toBeNull();
    expect(calls).toEqual(["/api/auth/session", "/api/auth/session"]);
  });

  it("looks again by itself when the connection returns", async () => {
    let n = 0;
    stub(() => (n++ === 0 ? Promise.reject(new TypeError("Failed to fetch")) : json(401, { detail: "Not signed in" })));
    mount();
    await connectScreen();
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
  });
});

describe("a rider's saved route", () => {
  const item = (n: number) => ({ id: `o${n}`, order_code: `RW-${n}`, customer_name: `Customer ${n}`, product: "Lamp", contact: "9876543210", instructions: null,
    status: "Pending", version: 1, location: { lat: 28.69, lng: 77.21 }, location_issue: null });
  const round = (id: string, n: number) => ({ round_id: id, round_name: `Round ${id}`, participating: true, setup: null, plan: null, reroute: null,
    sequence: [{ seq: 1, orders: [item(n)], customers: 1, shared: false, location: { lat: 28.69, lng: 77.21 }, location_issue: null }], unsequenced: [], postponed: [], completed: [] });
  const saved = (at: number) => ({ username: "asha", rider_name: "Asha", saved_at: at, rounds: [round("r1", 1), round("r2", 2)] }) as unknown as SavedRoute;
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));

  it("opens without a connection, with its time, and keeps a status change on the phone", async () => {
    vi.mocked(readRoute).mockResolvedValue(saved(new Date().setHours(0, 1, 0, 0)));
    stub(offline);
    mount();
    expect(await screen.findByText("Offline · saved route from 00:01")).toBeTruthy();
    expect(screen.getByTestId("next-name").textContent).toBe("Customer 1");
    expect(screen.getByTestId("next-navigate").getAttribute("href")).toContain("google.com/maps");
    fireEvent.click(screen.getByTestId("next-unavailable"));
    expect(await screen.findByText("Offline · saved route from 00:01 · 1 queued")).toBeTruthy();
    expect(screen.getByText("Postponed · waiting to sync")).toBeTruthy();
    expect(screen.getByText("Return stop")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Round" }), { target: { value: "r2" } });
    expect(screen.getByTestId("next-name").textContent).toBe("Customer 2");
    expect(new Set(calls)).toEqual(new Set(["/api/auth/session"]));   // nothing is sent without a session
    await update(() => []);
  });

  it("names the day when it was not saved today", async () => {
    vi.mocked(readRoute).mockResolvedValue(saved(new Date().setHours(0, 0, 0, 0) - 60_000));
    stub(offline);
    mount();
    expect(await screen.findByText(/^Offline · saved route from (Mon|Tue|Wed|Thu|Fri|Sat|Sun),? 23:59$/)).toBeTruthy();
  });

  it("stays on screen while looking again, and gives way to a server answer", async () => {
    vi.mocked(readRoute).mockResolvedValue(saved(Date.now()));
    let answer: () => Promise<Response> = offline;
    stub(() => answer());
    mount();
    await screen.findByTestId("next-name");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh" })); });
    expect(calls).toHaveLength(2);
    expect(screen.getByTestId("next-name")).toBeTruthy();
    answer = () => json(401, { detail: "Session expired; sign in again" });
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
    expect(screen.queryByTestId("next-name")).toBeNull();
  });

  it("disappears from the screen 18 hours after it was saved", async () => {
    vi.useFakeTimers();
    vi.mocked(readRoute).mockResolvedValue(saved(Date.now() - MAX_AGE_MS + 60_000));
    stub(offline);
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByTestId("next-name")).toBeTruthy();
    vi.mocked(readRoute).mockResolvedValue(null);   // the real one deletes it at this age
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByTestId("connect-screen")).toBeTruthy();
  });

  it("logging out without a connection shows the log-in page", async () => {
    vi.mocked(readRoute).mockResolvedValue(saved(Date.now()));
    stub(offline);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
  });
});
