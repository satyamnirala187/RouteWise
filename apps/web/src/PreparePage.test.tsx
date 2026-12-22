import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import PreparePage, { maskPhone } from "./pages/PreparePage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const ROUND = { id: "r1", name: "Import", label: "Today · Evening", created_at: "", orders: 3, needs_pin: 1 };
const order = (i: number, over: object = {}) => ({
  id: `o${i}`, order_code: `RW-${i}`, round_id: "r1", source_row: i, customer_name: `Customer ${i}`, product: `Product ${i}`, contact: "9876543210",
  instructions: null, location_link: "", status: "Pending", version: 1, stop_group: null, same_pin_as: [],
  location: { state: "resolved", lat: 28.69, lng: 77.21, source: "geo_uri", note: null, in_service_area: true },
  planning: { locked_rider_id: null, first_priority: false, assigned_rider_id: null }, ...over,
});
const FIX = { location: { state: "needs_correction", lat: null, lng: null, source: null, note: "Link did not resolve", in_service_area: null } };
const RIDERS = [
  { rider_id: "a", display_name: "Asha", username: "asha", account_active: true, participating: true, vehicle: "scooter", capacity: 5, start: "office",
    destination: { kind: "home" }, config_version: 1, confirmation: { state: "confirmed", confirmed_version: 1, confirmed_at: "" }, issues: [] },
  { rider_id: "b", display_name: "Rohan", username: "rohan", account_active: true, participating: true, vehicle: "bike", capacity: 5, start: "warehouse",
    destination: null, config_version: 1, confirmation: { state: "not_confirmed", confirmed_version: null, confirmed_at: null }, issues: [{ code: "destination_missing", reason: "x" }] },
];
const PLAN = {
  id: "p", round_id: "r1", version: 1, is_current: true, out_of_date: false, routes: [
    { rider_id: "a", rider: "Asha", vehicle: "scooter", capacity: 5, start: "office", destination: "home", open_route: false, road_distance_m: 4200, road_duration_s: 2280,
      stops: [{ seq: 1, orders: [{ id: "o1", order_code: "RW-1" }] }, { seq: 2, orders: [{ id: "o2", order_code: "RW-2" }] }], postponed: [], completed: [], rider_route: null },
  ],
};
function stub(over: { orders?: object[]; plan?: object | null; rounds?: object[] } = {}) {
  vi.stubGlobal("fetch", (url: string) => {
    if (url === "/api/admin/rounds") return json(200, over.rounds ?? [ROUND]);
    if (url.endsWith("/orders")) return json(200, over.orders ?? [order(1), order(2), order(3, FIX)]);
    if (url.endsWith("/riders")) return json(200, RIDERS);
    if (url.endsWith("/stop-groups")) return json(200, { groups: [], suggestions: [] });
    if (url.endsWith("/plans")) return json(200, over.plan ? [{ version: 1, is_current: true }] : []);
    if (url.endsWith("/plan")) return json(200, over.plan);
    return json(404, { detail: "no" });
  });
}
const open = () => render(<MemoryRouter><PreparePage onUnauthorized={() => {}} /></MemoryRouter>);

describe("Prepare page", () => {
  it("masks all but the first two digits of a phone number and shows nothing for short values", () => {
    expect(maskPhone("98765 43210")).toBe("98XXX XXXXX");
    expect(maskPhone("12345")).toBeNull();
  });

  it("summarises orders, riders and plan, marks the order that needs a pin, and opens Fix pin from the header action", async () => {
    stub();
    open();
    const summary = await screen.findByRole("group", { name: "Round summary" });
    expect(summary.textContent).toContain("1 needs fixing");
    expect(summary.textContent).toContain("1 not ready");          // Rohan has no destination
    expect(summary.textContent).toContain("Waiting");
    expect(screen.getByText("3 orders · 2 riders · Plan not made")).toBeTruthy();
    expect(within(screen.getByTestId("prepare-riders")).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["AAshaHome · confirmedReady", "RRohanNo destination · not confirmedNot ready"]);
    fireEvent.click(screen.getByRole("button", { name: "Fix 1 order" }));
    expect(await screen.findByText("Phone 98XXX XXXXX")).toBeTruthy();       // never the whole number
    expect(screen.getByText("Pin not confirmed")).toBeTruthy();
    expect(screen.queryByText("9876543210")).toBeNull();
  });

  it("with a plan, shows each rider's stops with distance and time, and a stop opens its order", async () => {
    stub({ orders: [order(1), order(2)], plan: PLAN });
    open();
    const routes = await screen.findByTestId("routes");
    expect(within(routes).getByTestId("route-distance").textContent).toBe("4.2 km · ≈ 38 min");
    expect(within(routes).getAllByTestId("stop-order").map((s) => s.textContent)).toEqual(["Customer 1", "Customer 2"]);
    expect(screen.getByRole("button", { name: "Re-plan" })).toBeTruthy();
    fireEvent.click(within(routes).getByText("Customer 2"));
    expect(await screen.findByTestId("order-editor")).toBeTruthy();
  });

  it("an out-of-date plan says so on the plan card and on every route", async () => {
    stub({ orders: [order(1), order(2)], plan: { ...PLAN, out_of_date: true } });
    open();
    await screen.findByTestId("routes");
    expect(screen.getAllByText("Out of date").length).toBeGreaterThanOrEqual(3);   // flow card, plan card, the route
  });

  it("keeps 150 orders with very long names in one scrollable table", async () => {
    const long = "Aleksandrina ".repeat(20);
    stub({ orders: Array.from({ length: 150 }, (_, i) => order(i + 1, i === 0 ? { customer_name: long } : {})) });
    open();
    expect((await screen.findAllByTestId("order-row")).length).toBe(150);
    expect(screen.getByText("150 customers")).toBeTruthy();
    const name = within(screen.getAllByTestId("order-row")[0]).getByText(long.trim());
    expect(name.className).toContain("break-words");
    expect(name.closest("div")!.className).toContain("overflow-y-auto");
  });

  it("without any round it offers to import", async () => {
    stub({ rounds: [] });
    open();
    expect(await screen.findByRole("heading", { name: "No round yet" })).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("link", { name: "Import orders" }) as HTMLAnchorElement).getAttribute("href")).toBe("/admin/import"));
  });
});
