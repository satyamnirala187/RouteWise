import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "./api";
import { update } from "./offline/queue";
import RiderPage from "./pages/RiderPage";

afterEach(async () => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); await update(() => []); Reflect.deleteProperty(navigator, "geolocation"); });

// The phone's camera gives a large picture; the browser can read and draw it (jsdom itself cannot).
const drawn: HTMLCanvasElement[] = [];
beforeEach(() => {
  drawn.length = 0;
  vi.stubGlobal("createImageBitmap", async (f: File) => { if (f.name !== "photo.jpg") throw new Error("not a picture"); return { width: 4000, height: 3000, close() {} }; });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as unknown as RenderingContext);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type) { drawn.push(this); return `data:${type};base64,/9j/AAAA`; });
});
const photograph = (near: HTMLElement, name = "photo.jpg") => fireEvent.change(within(near).getByTestId("camera"), { target: { files: [new File(["x"], name)] } });
/** Take the photo and say yes, as soon as the page lets us. */
async function deliver(near: HTMLElement, panel: "next-confirm" | "confirm-delivered" = "next-confirm") {
  photograph(near);
  const question = within(await screen.findByTestId(panel));
  await question.findByRole("img");
  fireEvent.click(question.getByText("Yes, delivered"));
}

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const item = (status: string, version: number) => ({ id: "o1", order_code: "RW-1", customer_name: "Customer 1", product: "Parcel", quantity: 2, contact: "0000003 0001",
  instructions: null, status, version, location: { lat: 28.69, lng: 77.21 }, location_issue: null });
const view = (id: string, status: string, version: number) => ({ round_id: id, round_name: id, created_at: "2026-12-23T16:46:00Z", participating: false, setup: null, plan: null, sequence: [], reroute: null,
  unsequenced: status === "Pending" ? [item(status, version)] : [], postponed: status === "Postponed" ? [item(status, version)] : [], completed: status === "Completed" ? [item(status, version)] : [] });
const round = (id: string, pending: number) => ({ round_id: id, round_name: "Import 23 Dec.xlsx", created_at: "2026-12-23T16:46:00Z", participating: false, confirmation: null, has_plan: false, orders: { pending, postponed: 0, completed: 1 }, offer: null });

/** A server holding one order in round "a"; `answer` may replace the answer to a status change after it was applied, or "refuse" it. */
function serve(start: string, rounds = [round("a", 0)], answer?: (body: { status: string }) => Promise<Response> | "refuse" | null, onSignOut = () => {}) {
  let status = start, version = 5;
  const sent: { status: string; expected_version: number; op_id: string; photo?: object }[] = [];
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
  it("completes a return stop through Pending, only with a photo and after the confirmation", async () => {
    const sent = serve("Postponed");
    expect(within(await stop()).getByText("Return stop")).toBeTruthy();
    const opened = vi.spyOn(screen.getByTestId("camera"), "click");
    fireEvent.click(screen.getByTestId("next-completed"));
    expect(opened).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("next-confirm")).toBeNull();   // no photo, no question
    photograph(await stop());
    const question = within(screen.getByTestId("next-confirm"));
    expect(question.getByText("Preparing photo…")).toBeTruthy();
    expect(question.getByText<HTMLButtonElement>("Yes, delivered").disabled).toBe(true);
    await question.findByRole("img");
    expect(question.getByText("No location")).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.click(question.getByText("Yes, delivered"));
    expect(await screen.findByText("Route complete")).toBeTruthy();
    expect(sent).toMatchObject([{ status: "Pending", expected_version: 5 }, { status: "Completed", expected_version: 6 }]);
    expect(sent.map((s) => s.photo)).toEqual([undefined, { image: "/9j/AAAA", taken_at: expect.stringMatching(/^20.*Z$/), lat: null, lng: null, accuracy_m: null }]);
    expect([drawn[0].width, drawn[0].height]).toEqual([1280, 960]);   // made small before it is stored or sent
  });

  it("sends where the photo was taken, and asks again for a file that is no picture", async () => {
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition: (ok: (p: object) => void) => ok({ coords: { latitude: 28.6951, longitude: 77.2147, accuracy: 250 }, timestamp: Date.now() }) } });
    const sent = serve("Pending", [round("a", 1)]);
    const row = await screen.findByTestId("rider-order");
    photograph(row, "notes.txt");
    const question = within(await screen.findByTestId("confirm-delivered"));
    expect(await question.findByText("Photo not usable. Take it again.")).toBeTruthy();
    expect(question.getByText<HTMLButtonElement>("Yes, delivered").disabled).toBe(true);
    photograph(row);
    await question.findByRole("img");
    expect(question.queryByText("No location")).toBeNull();
    fireEvent.click(question.getByText("Yes, delivered"));
    expect(await screen.findByText("Route complete")).toBeTruthy();
    expect(sent[0].photo).toMatchObject({ lat: 28.6951, lng: 77.2147, accuracy_m: 250 });   // however inexact: the office sees it
  });

  it("offers a new round to accept or reject, and shows it only as an offer until then", async () => {
    const offered = (id: string) => ({ ...round(id, 0), orders: { pending: 0, postponed: 0, completed: 0 }, participating: true, offer: { place: "B", start: "warehouse", vehicle: "bike", capacity: 12 } });
    const rounds: object[] = [offered("new")];
    const answers: object[] = [];
    serve("Pending", rounds as never);
    const server = fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (!url.endsWith("/offer")) return server(url, init);
      answers.push([url, JSON.parse(String(init!.body))]);
      rounds.splice(0);
      return json(200, { offer: "rejected" });
    });
    const card = within(await screen.findByTestId("offer"));
    expect(card.getByText("New round · Place B")).toBeTruthy();
    expect(card.getByText("Start Warehouse · Motorbike · up to 12 orders")).toBeTruthy();
    expect(screen.queryByTestId("no-rounds")).toBeNull();
    expect(screen.queryByTestId("delivery-view")).toBeNull();
    fireEvent.click(card.getByText("Reject"));
    expect(await screen.findByTestId("no-rounds")).toBeTruthy();
    expect(screen.queryByTestId("offer")).toBeNull();
    expect(answers).toEqual([["/api/rider/rounds/new/offer", { accept: false }]]);
  });

  it("opens an accepted round when the last one is finished, and stays with the customer when it is not", async () => {
    for (const status of ["Completed", "Pending"]) {
      const offered = { ...round("new", 0), orders: { pending: 0, postponed: 0, completed: 0 }, participating: true, offer: { place: "A", start: "office", vehicle: "bike", capacity: 12 } };
      const rounds: object[] = [offered, round("a", status === "Pending" ? 1 : 0)];
      serve(status, rounds as never);
      const server = fetch;
      vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
        if (!url.endsWith("/offer")) return server(url, init);
        rounds[0] = { ...offered, offer: null };
        return json(200, { offer: "accepted" });
      });
      await screen.findByTestId("delivery-view");
      fireEvent.click(await screen.findByText("Accept"));
      await waitFor(() => expect(screen.queryByTestId("offer")).toBeNull());
      await waitFor(() => expect(screen.getByTestId("delivery-view").getAttribute("data-round")).toBe(status === "Completed" ? "new" : "a"));
      cleanup();
    }
  });

  it("switches the rider Online and Offline, says when notifications are off, and never claims a switch the server did not make", async () => {
    serve("Completed");
    const server = fetch, asked: object[] = [];
    let works = true;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url !== "/api/rider/availability") return server(url, init);
      asked.push(JSON.parse(String(init!.body)));
      return works ? json(200, asked.at(-1)) : Promise.reject(new TypeError("Failed to fetch"));
    });
    const toggle = await screen.findByRole("switch", { name: "Online for new rounds" });
    expect([toggle.textContent, toggle.getAttribute("aria-checked")]).toEqual(["Offline", "false"]);
    expect(screen.getByText("Not taking rounds")).toBeTruthy();   // and the header never says Online beside it
    fireEvent.click(toggle);
    expect(await screen.findByText("Notifications off")).toBeTruthy();   // this browser has none: the page shows offers by itself
    expect([toggle.textContent, toggle.getAttribute("aria-checked")]).toEqual(["Online", "true"]);
    expect(screen.queryByText("Not taking rounds")).toBeNull();
    works = false;
    fireEvent.click(toggle);
    expect(await screen.findByText("The server did not answer.")).toBeTruthy();
    expect(toggle.textContent).toBe("Online");
    expect(asked).toEqual([{ online: true }, { online: false }]);
  });

  it("a change without an answer is queued, shown as waiting, and sent again by itself with the same id", async () => {
    let lost = true;
    const sent = serve("Postponed", undefined, (b) => (b.status === "Completed" && lost ? Promise.reject(new TypeError("Failed to fetch")) : null));
    await deliver(await stop());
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
    expect(sent.length).toBeGreaterThan(2);
    for (const s of sent.slice(1)) expect(s.photo).toMatchObject({ image: "/9j/AAAA" });   // the same photo, sent again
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
      await deliver(await screen.findByTestId("rider-order"), "confirm-delivered");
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
    expect(screen.queryByText(/^Offline ·/)).toBeNull();
  });

  it("changes nothing by itself while a question is open or the screen is touched, and catches up afterwards", async () => {
    const rounds = [round("a", 1)];
    serve("Pending", rounds);
    const back = () => document.dispatchEvent(new Event("visibilitychange"));
    const list = () => screen.queryByRole("combobox", { name: "Round" });
    photograph(await screen.findByTestId("rider-order"));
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
