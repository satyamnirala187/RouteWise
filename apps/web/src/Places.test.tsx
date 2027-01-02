import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminOrder } from "./api";
import OrderEditor from "./components/OrderEditor";
import RoundSetup from "./components/RoundSetup";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ORDER = {
  id: "o", order_code: "RW-1", round_id: "r", source_row: 2, customer_name: "Customer", product: "Box", quantity: 2, contact: "0000000001", instructions: null,
  location_link: "", status: "Pending", version: 1, stop_group: null, same_pin_as: [], planning: { locked_rider_id: null, first_priority: false, assigned_rider_id: null },
  location: { state: "resolved", lat: 28.69, lng: 77.21, source: "geo_uri", note: null, in_service_area: true },
} as unknown as AdminOrder;
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

describe("places", () => {
  it("offers a round only the riders of its place, and a round from before places every rider", async () => {
    const rider = (name: string, place: string | null) => ({ id: name, username: name, display_name: name, default_vehicle: "bike", place, online: name !== "N", account_active: true, version: 1 });
    vi.stubGlobal("fetch", (url: string) => json(url === "/api/admin/riders" ? [rider("X", "A"), rider("Z", "B"), rider("N", null)] : url.endsWith("/riders") ? [] : { configuration_blockers: [], riders: { participating: 0, confirmed: 0 } }));
    const offline: string[] = [];
    const offered = async (place: "A" | "B" | null) => {
      render(<RoundSetup roundId="r" place={place} onPlan={() => {}} onUnauthorized={() => {}} />);
      const options = [...(await screen.findByLabelText<HTMLSelectElement>("Rider")).options];
      const names = options.map((o) => o.value).filter(Boolean);
      offline.push(...options.filter((o) => o.disabled).map((o) => o.textContent!));
      cleanup();
      return names;
    };
    expect([await offered("A"), await offered("B"), await offered(null)]).toEqual([["X"], ["Z"], ["X", "Z", "N"]]);
    expect(offline).toEqual(["N (N) · Offline"]);   // seen, but only an Online rider can be added
  });

  it("edits an order's quantity and shows the round's place without a way to change it", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => { sent.push(JSON.parse(init.body as string)); return json({ ...ORDER, version: 2, quantity: 5 }); });
    render(<OrderEditor order={ORDER} place="A" onSaved={() => {}} onUnauthorized={() => {}} />);
    expect(screen.getByTestId("order-place").textContent).toBe("Place A");
    expect(screen.queryByLabelText(/Place/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(sent[0]).toMatchObject({ quantity: 5, product: "Box" }));
  });
});
