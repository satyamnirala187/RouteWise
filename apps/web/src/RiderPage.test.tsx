import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "./api";
import { update } from "./offline/queue";
import RiderPage from "./pages/RiderPage";

afterEach(async () => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); await update(() => []); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const item = (status: string, version: number) => ({ id: "o1", order_code: "RW-1", customer_name: "Customer 1", product: "Parcel", contact: "0000003 0001",
  instructions: null, status, version, location: { lat: 28.69, lng: 77.21 }, location_issue: null });
const view = (id: string, status: string, version: number) => ({ round_id: id, round_name: id, created_at: "2026-12-23T16:46:00Z", participating: false, setup: null, plan: null, sequence: [], reroute: null,
  unsequenced: status === "Pending" ? [item(status, version)] : [], postponed: status === "Postponed" ? [item(status, version)] : [], completed: status === "Completed" ? [item(status, version)] : [] });
const round = (id: string, pending: number) => ({ round_id: id, round_name: "Import 23 Dec.xlsx", created_at: "2026-12-23T16:46:00Z", participating: false, confirmation: null, has_plan: false, orders: { pending, postponed: 0, completed: 1 } });

/** A server holding one order in round "a"; `answer` may replace the answer to a status change after it was applied, or "refuse" it. */
function serve(start: string, rounds = [round("a", 0)], answer?: (body: { status: string }) => Promise<Response> | "refuse" | null, onSignOut = () => {}) {
  let status = start, version = 5;
  const sent: { status: string; expected_version: number; op_id: string }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url === "/api/rider/delivery-rounds") return json(200, rounds);
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      sent.push(body);
      const reply = answer?.(body);
      if (reply === "refuse") return json(409, { detail: { code: "order_changed", message: "x" } });
      const changed = status !== body.status;
      if (changed) { status = body.status; version += 1; }
      return reply ?? json(200, { changed, version, order: item(status, version), view: view("a", status, version) });
    }
    return !url.includes("/a/") ? json(200, view(url.split("/")[4], "Pending", 1)) : json(200, view("a", status, version));
  });
  render(<MemoryRouter><RiderPage session={{ username: "r", rider_name: "Rider" } as SessionInfo} onSignOut={onSignOut} onUnauthorized={() => {}} /></MemoryRouter>);
  return sent;
}
const stop = () => screen.findByTestId("next-customer");

describe("Rider page", () => {
  it("completes a return stop through Pending, only after the confirmation", async () => {
    const sent = serve("Postponed");
    expect(within(await stop()).getByText("Return stop")).toBeTruthy();
    fireEvent.click(screen.getByTestId("next-completed"));
    expect(sent).toEqual([]);
    fireEvent.click(within(screen.getByTestId("next-confirm")).getByText("Yes, delivered"));
    expect(await screen.findByText("Route complete")).toBeTruthy();
    expect(sent).toMatchObject([{ status: "Pending", expected_version: 5 }, { status: "Completed", expected_version: 6 }]);
  });

  it("a change without an answer is queued, shown as waiting, and sent again by itself with the same id", async () => {
    let lost = true;
    const sent = serve("Postponed", undefined, (b) => (b.status === "Completed" && lost ? Promise.reject(new TypeError("Failed to fetch")) : null));
    await stop();
    fireEvent.click(screen.getByTestId("next-completed"));
    fireEvent.click(within(screen.getByTestId("next-confirm")).getByText("Yes, delivered"));
    expect(await screen.findByText("Completed · waiting to sync")).toBeTruthy();
    expect(screen.getByText(/^Offline · route from \d\d:\d\d · 1 queued$/)).toBeTruthy();
    expect(screen.getByTestId("waiting").textContent).toBe("Waiting to sync");
    expect(screen.getByTestId("rider-order").getAttribute("data-status")).toBe("Completed");
    lost = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("1 update saved")).toBeTruthy();
    expect(screen.queryByTestId("waiting")).toBeNull();
    expect(screen.queryByText(/queued/)).toBeNull();
    expect(sent[0].status).toBe("Pending");
    expect(new Set(sent.slice(1).map((s) => s.op_id)).size).toBe(1);
  });

  it("says Not saved when the server refuses, shows the server's status, and retries from it", async () => {
    let refuse = true;
    const sent = serve("Pending", undefined, () => (refuse ? "refuse" : null));
    fireEvent.click(within(await screen.findByTestId("status-actions")).getByText("Postpone"));
    const notice = await screen.findByTestId("not-saved");
    expect(notice.textContent).toContain("Not saved: PostponedCustomer 1 · now Pending");
    expect(screen.queryByText(/saved as|waiting to sync/)).toBeNull();
    expect(screen.getByTestId("rider-order").getAttribute("data-status")).toBe("Pending");
    refuse = false;
    fireEvent.click(within(notice).getByText("Retry"));
    expect(await screen.findByText("RW-1 saved as Postponed.")).toBeTruthy();
    expect(screen.queryByTestId("not-saved")).toBeNull();
    expect(sent.map((s) => s.status)).toEqual(["Postponed", "Postponed"]);
    expect(sent[1].op_id).not.toBe(sent[0].op_id);   // a new decision, not a repeat
  });

  it("asks before a log-out that would leave updates unsent", async () => {
    const signOut = vi.fn();
    serve("Pending", undefined, () => Promise.reject(new TypeError("Failed to fetch")), signOut);
    fireEvent.click(within(await screen.findByTestId("status-actions")).getByText("Postpone"));
    await screen.findByText(/1 queued/);
    fireEvent.click(screen.getByText("Log out"));
    const ask = await screen.findByRole("dialog", { name: "1 update not sent" });
    expect(signOut).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByText("Log out"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("opens the oldest unfinished round, and shows the round list only while two or more are unfinished", async () => {
    serve("Pending", [round("done", 0), round("a", 1), round("older", 0)]);
    await waitFor(() => expect(screen.getByTestId("delivery-view").getAttribute("data-round")).toBe("a"));
    expect(screen.queryByRole("combobox", { name: "Round" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    cleanup();
    serve("Pending", [round("newest", 3), round("b", 2), round("a", 1), round("done", 0)]);
    await waitFor(() => expect(screen.getByTestId("delivery-view").getAttribute("data-round")).toBe("a"));
    const list = screen.getByRole("combobox", { name: "Round" });
    expect([...list.querySelectorAll("option")].map((o) => o.textContent)).toEqual([expect.stringMatching(/^Wed,? 23 Dec.*· 1 left$/), expect.stringMatching(/· 2 left$/), expect.stringMatching(/· 3 left$/)]);
    expect(list.textContent).not.toMatch(/xlsx|Import/);
    fireEvent.change(list, { target: { value: "b" } });
    await waitFor(() => expect(screen.getByTestId("delivery-view").getAttribute("data-round")).toBe("b"));
  });

  it("stays on a finished round until Done, then opens the next unfinished one or says there is none", async () => {
    const finish = async () => {
      fireEvent.click(within(await screen.findByTestId("status-actions")).getByText("Completed"));
      fireEvent.click(within(await screen.findByTestId("confirm-delivered")).getByText("Yes, delivered"));
      fireEvent.click(await screen.findByText("Done"));
    };
    serve("Pending", [round("newest", 1), round("b", 1), round("a", 1)]);
    await finish();
    await waitFor(() => expect(screen.getByTestId("delivery-view").getAttribute("data-round")).toBe("b"));
    cleanup();
    serve("Pending", [round("a", 1)]);
    await finish();
    expect(await screen.findByText("No other deliveries")).toBeTruthy();
  });

  it("reads the server again by itself when the page comes back to the front", async () => {
    const rounds = [round("a", 0)];
    serve("Completed", rounds);
    await screen.findByText("Route complete");
    rounds.unshift(round("b", 1), round("c", 1));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByRole("combobox", { name: "Round" })).toBeTruthy();
  });

  it.each(["/api/rider/delivery-rounds", "/api/rider/rounds/a/deliveries"])("a refresh of %s that never gets an answer does not stop the later ones", async (hanging) => {
    const limits: AbortController[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => { const c = new AbortController(); limits.push(c); return c.signal; });
    const back = () => document.dispatchEvent(new Event("visibilitychange"));
    const rounds = [round("a", 0)];
    serve("Completed", rounds);
    await screen.findByText("Route complete");
    const answering = fetch, hung = vi.fn();
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (url !== hanging ? answering(url, init)
      : new Promise((_, no) => { hung(); init?.signal?.addEventListener("abort", () => no(init.signal!.reason)); })));
    back();
    await waitFor(() => expect(hung).toHaveBeenCalled());
    limits.forEach((c) => c.abort(new DOMException("too long", "TimeoutError")));
    expect(await screen.findByText(/^Offline · route from/)).toBeTruthy();   // not "Online" while nothing arrives
    vi.stubGlobal("fetch", answering);
    rounds.unshift(round("b", 1), round("c", 1));
    back();
    expect(await screen.findByRole("combobox", { name: "Round" })).toBeTruthy();
    expect(screen.queryByText(/^Offline/)).toBeNull();
  });

  it("changes nothing by itself while a question is open or the screen is touched, and catches up afterwards", async () => {
    const rounds = [round("a", 1)];
    serve("Pending", rounds);
    const back = () => document.dispatchEvent(new Event("visibilitychange"));
    const list = () => screen.queryByRole("combobox", { name: "Round" });
    fireEvent.click(within(await screen.findByTestId("status-actions")).getByText("Completed"));
    const question = await screen.findByTestId("confirm-delivered");
    rounds.unshift(round("b", 1));
    back();
    await new Promise((r) => setTimeout(r, 700));
    expect(list()).toBeNull();
    expect(screen.getByTestId("confirm-delivered")).toBe(question);

    fireEvent.pointerDown(document.body);   // a finger stays on the screen after Cancel
    fireEvent.click(within(question).getByText("Cancel"));
    await new Promise((r) => setTimeout(r, 700));
    expect(list()).toBeNull();
    fireEvent.pointerUp(document.body);
    back();                                  // the page was put away and is opened again: nobody is touching it
    await waitFor(() => expect(list()).toBeTruthy());
  });

  it("shows what was saved when the page opens with a change that still waits, although two syncs start at once", async () => {
    await update(() => [{ username: "r", op_id: "00000000-0000-4000-8000-000000000001", order_id: "o1", order_code: "RW-1", status: "Completed", version: 5 }]);
    const sent = serve("Pending", [round("a", 1)]);
    expect(await screen.findByText("1 update saved")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/queued/)).toBeNull());
    expect(screen.getByText("Route complete")).toBeTruthy();
    expect(screen.getByTestId("rider-order").getAttribute("data-status")).toBe("Completed");
    expect(new Set(sent.map((s) => s.op_id)).size).toBe(1);
  });
});
