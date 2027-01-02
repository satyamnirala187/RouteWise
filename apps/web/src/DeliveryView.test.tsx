import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryItem, DeliveryView as View, Status } from "./api";
import DeliveryView, { type StatusActions } from "./components/DeliveryView";

afterEach(cleanup);   // vitest has no globals here, so the library does not clean up by itself

const item = (code: string, status: Status = "Pending", over: Partial<DeliveryItem> = {}): DeliveryItem => ({
  id: `id-${code}`, order_code: code, customer_name: `Customer ${code}`, product: "Synthetic parcel", quantity: null, contact: "0000000001",
  instructions: null, status, version: 1, location: { lat: 28.69, lng: 77.21 }, location_issue: null, ...over,
});
const stop = (seq: number, orders: DeliveryItem[], shared = orders.length > 1): View["sequence"][number] => ({
  seq, orders, customers: orders.filter((o) => o.status === "Pending").length, shared,
  location: orders[0]?.location ?? null, location_issue: null,
});
const route = { vehicle: "scooter" as const, start: { kind: "office" as const, label: "Office" }, destination: { kind: "home" as const, label: null }, open_route: false, road_distance_m: 5000, road_duration_s: 600 };
const plan = (over: Partial<NonNullable<View["plan"]>> = {}): NonNullable<View["plan"]> => ({
  version: 1, is_current: true, created_at: "2026-10-20T08:00:00Z", out_of_date: false, progress_since_plan: false, superseded_versions: 0,
  real_road: true, recorded: true, route, rider_route: null, ...over,
});
const view = (parts: Partial<View>): View => ({
  round_id: "r", round_name: "Round", created_at: "2026-10-20T08:00:00Z", participating: true,
  setup: { start: { kind: "office", label: "Office" }, destination: { kind: "home", label: null }, vehicle: "scooter", confirmation: "confirmed", pickup: { kind: "office", label: "Office", at: null } },
  plan: plan(), sequence: [], unsequenced: [], postponed: [], completed: [], reroute: null, ...parts,
});

describe("shared stops", () => {
  const shared = view({ sequence: [stop(1, [item("B"), item("A")]), stop(2, [item("C")])] });

  it("render one container per stop with its customer count and exactly one Navigate for a shared stop", () => {
    render(<DeliveryView view={shared} />);
    const stops = screen.getAllByTestId("rider-stop");
    expect(stops.map((s) => s.getAttribute("data-customers"))).toEqual(["2", "1"]);
    const first = within(stops[0]);
    expect(first.getByTestId("stop-customers").textContent).toBe("2 customers at this location");
    expect(first.getAllByTestId("navigate-link")).toHaveLength(1);
    expect(first.getAllByTestId("navigate-link")[0].getAttribute("href")).toContain("destination=28.690000%2C77.210000");
    expect(first.getAllByTestId("rider-order")).toHaveLength(2);
    expect(first.getAllByTestId("call-link")).toHaveLength(2);                          // each customer keeps their own Call
    expect(within(first.getAllByTestId("rider-order")[0]).queryByTestId("navigate-link")).toBeNull();
    expect(within(stops[1]).getAllByTestId("navigate-link")).toHaveLength(1);           // a one-customer stop: its one Navigate
  });

  it("keep the server's order of customers inside the stop (priority customers lead)", () => {
    render(<DeliveryView view={shared} />);
    const cards = within(screen.getAllByTestId("rider-stop")[0]).getAllByTestId("rider-order");
    expect(cards.map((c) => c.getAttribute("data-order"))).toEqual(["B", "A"]);
    expect(within(cards[0]).getByTestId("next-customer-badge")).toBeTruthy();
    expect(within(cards[1]).queryByTestId("next-customer-badge")).toBeNull();
  });

  it("never merge two stops that merely share a pin", () => {
    const v = view({ sequence: [stop(1, [item("A")], false), stop(2, [item("B")], false)] });
    render(<DeliveryView view={v} />);
    expect(screen.getAllByTestId("rider-stop")).toHaveLength(2);
    expect(screen.queryByTestId("stop-customers")).toBeNull();
    expect(screen.getAllByTestId("navigate-link")).toHaveLength(2);
  });

  it("show the stop's own location problem once, with no Navigate, when its customers no longer share a valid pin", () => {
    const broken = { ...stop(1, [item("A"), item("B")]), location: null, location_issue: "The customers at this stop no longer share one valid pin; ask your admin to check them." };
    render(<DeliveryView view={view({ sequence: [broken] })} />);
    expect(screen.queryByTestId("navigate-link")).toBeNull();
    expect(screen.getAllByTestId("navigate-unavailable")).toHaveLength(1);
    expect(screen.getByTestId("navigate-unavailable").textContent).toContain("no longer share one valid pin");
  });

  it("keep one Navigate when the other customers are no longer Pending", () => {
    const v = view({ sequence: [stop(1, [item("A")], true)], completed: [item("X", "Completed")] });
    render(<DeliveryView view={v} />);
    expect(screen.getAllByTestId("navigate-link")).toHaveLength(1);
  });
});

describe("the next stop", () => {
  it("makes further customers at the same stop stand out, shows no phone number, and calls directly", () => {
    render(<DeliveryView view={view({ sequence: [stop(1, [item("A", "Pending", { contact: "9876543210" }), item("B")])] })} />);
    expect(screen.getByTestId("next-others").textContent).toBe("+1 more customer at this stop");
    expect(screen.getByTestId("next-others").className).toContain("bg-rw-yellow");
    expect(screen.getByTestId("next-customer").textContent).not.toMatch(/Phone|98/);
    expect(screen.getByTestId("next-call").getAttribute("href")).toBe("tel:9876543210");
    cleanup();
    render(<DeliveryView view={view({ sequence: [stop(1, [item("A")])] })} />);
    expect(screen.queryByTestId("next-others")).toBeNull();
    expect(screen.queryByText(/Plan version|No route has been planned/)).toBeNull();
  });
});

it("shows the quantity with the product, on the first screen and in the full route", () => {
  render(<DeliveryView view={view({ sequence: [stop(1, [item("A", "Pending", { quantity: 3 })]), stop(2, [item("B")])] })} />);
  expect(within(screen.getByTestId("next-customer")).getByText("Synthetic parcel × 3")).toBeTruthy();
  expect(screen.getAllByTestId("product").map((p) => p.textContent)).toEqual(["Synthetic parcel × 3", "Synthetic parcel"]);   // an old import has none
});

describe("status actions while the route is recalculated", () => {
  it("are all disabled", () => {
    const actions: StatusActions = { saving: null, blocked: true, proof: null, waiting: new Set(), change: vi.fn(), take: vi.fn(), cancel: vi.fn() };
    render(<DeliveryView view={view({ sequence: [stop(1, [item("A"), item("B")]), stop(2, [item("C")])] })} actions={actions} />);
    const buttons = [...screen.getAllByRole("button")];
    expect(buttons.length).toBeGreaterThan(4);
    for (const b of buttons) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});
