import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "./api";
import RiderPage from "./pages/RiderPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const item = (status: string, version: number) => ({ id: "o1", order_code: "RW-1", customer_name: "Customer 1", product: "Parcel", contact: "0000003 0001",
  instructions: null, status, version, location: { lat: 28.69, lng: 77.21 }, location_issue: null });
const view = (id: string, status: string, version: number) => ({ round_id: id, round_name: id, participating: false, setup: null, plan: null, sequence: [], reroute: null,
  unsequenced: status === "Pending" ? [item(status, version)] : [], postponed: status === "Postponed" ? [item(status, version)] : [], completed: status === "Completed" ? [item(status, version)] : [] });
const round = (id: string, pending: number) => ({ round_id: id, round_name: id, participating: false, confirmation: null, has_plan: false, orders: { pending, postponed: 0, completed: 1 } });

/** A server holding one order in round "a"; `answer` may replace the answer to a status change after it was applied. */
function serve(start: string, rounds = [round("a", 0)], answer?: (body: { status: string }) => Promise<Response> | null) {
  let status = start, version = 5;
  const sent: { status: string; expected_version: number }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url === "/api/rider/delivery-rounds") return json(200, rounds);
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      sent.push(body);
      const changed = status !== body.status;
      if (changed) { status = body.status; version += 1; }
      return answer?.(body) ?? json(200, { changed, order: item(status, version), view: view("a", status, version) });
    }
    return url.includes("/b/") ? json(200, view("b", "Pending", 1)) : json(200, view("a", status, version));
  });
  render(<MemoryRouter><RiderPage session={{ username: "r", rider_name: "Rider" } as SessionInfo} onSignOut={() => {}} onUnauthorized={() => {}} /></MemoryRouter>);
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
    expect(sent).toEqual([{ status: "Pending", expected_version: 5 }, { status: "Completed", expected_version: 6 }]);
  });

  it("shows what the server confirmed when only the first half of a return is answered, and retries just the rest", async () => {
    let lost = true;
    const sent = serve("Postponed", undefined, (b) => (b.status === "Completed" && lost ? Promise.reject(new TypeError("Failed to fetch")) : null));
    await stop();
    fireEvent.click(screen.getByTestId("next-completed"));
    fireEvent.click(within(screen.getByTestId("next-confirm")).getByText("Yes, delivered"));
    const failed = await screen.findByTestId("next-failed");
    expect(failed.textContent).toContain("Could not confirm the save");
    expect(screen.getByTestId("rider-order").getAttribute("data-status")).toBe("Pending");
    lost = false;
    fireEvent.click(within(failed).getByText("Retry: mark Completed"));
    expect(await screen.findByText("Route complete")).toBeTruthy();
    expect(sent.map((s) => s.status)).toEqual(["Pending", "Completed", "Completed"]);
  });

  it("Done opens another round with work left, or says there is none", async () => {
    serve("Completed", [round("a", 0), round("b", 1)]);
    fireEvent.click(await screen.findByText("Done"));
    await waitFor(() => expect(screen.getByTestId("delivery-view").getAttribute("data-round")).toBe("b"));
    cleanup();
    serve("Completed");
    fireEvent.click(await screen.findByText("Done"));
    expect(await screen.findByText("No other deliveries")).toBeTruthy();
  });
});
