import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import PreparePage, { maskPhone } from "./pages/PreparePage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const ROUND = { id: "r1", name: "Import", label: "Today · Evening", created_at: "", place: "A", orders: 3, needs_pin: 1 };
const order = (i: number, over: object = {}) => ({
  id: `o${i}`, order_code: `RW-${i}`, round_id: "r1", source_row: i, customer_name: `Customer ${i}`, product: `Product ${i}`, quantity: i, contact: "9876543210",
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
  id: "p", round_id: "r1", version: 1, is_current: true, out_of_date: false, issued_at: null as string | null, routes: [
    { rider_id: "a", rider: "Asha", vehicle: "scooter", capacity: 5, start: "office", destination: "home", open_route: false, road_distance_m: 4200, road_duration_s: 2280,
      stops: [{ seq: 1, orders: [{ id: "o1", order_code: "RW-1" }] }, { seq: 2, orders: [{ id: "o2", order_code: "RW-2" }] }], postponed: [], completed: [], rider_route: null },
  ],
};
const RUN = { id: "run1", round_id: "r1", state: "running", mode: "smart", input_version: 1, requested_at: "", started_at: null, finished_at: null, error: null, plan_version: null, timings: null };
type Reply = (body: unknown) => Promise<Response>;
/** `post` answers mutations by the end of their URL; `runs` and `skipped` are read again on every refresh. */
function stub(over: { orders?: object[]; plan?: object | null; rounds?: object[]; runs?: object[]; skipped?: object[]; groups?: () => Promise<Response>; post?: Record<string, Reply> } = {}) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    if (init.method && init.method !== "GET") {
      const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
      sent.push({ url, method: init.method, body });
      const hit = Object.entries(over.post ?? {}).find(([k]) => url.endsWith(k));
      return hit ? hit[1](body) : json(404, { detail: "no" });
    }
    if (url.endsWith("/planning-runs")) return json(200, over.runs ?? []);
    if (url.includes("/planning-runs/")) return json(200, (over.runs ?? [])[0]);
    if (url.endsWith("/skipped-rows")) return json(200, over.skipped ?? []);
    if (url === "/api/admin/rounds") return json(200, over.rounds ?? [ROUND]);
    if (url.endsWith("/orders")) return json(200, over.orders ?? [order(1), order(2), order(3, FIX)]);
    if (url.endsWith("/riders")) return json(200, RIDERS);
    if (url.endsWith("/stop-groups")) return over.groups?.() ?? json(200, { groups: [], suggestions: [] });
    if (url.endsWith("/plans")) return json(200, over.plan ? [{ version: 1, is_current: true }] : []);
    if (url.endsWith("/plan")) return json(200, over.plan);
    return json(404, { detail: "no" });
  });
  return sent;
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
    expect(screen.getByText("Place A · 3 orders · 2 riders · Plan not made")).toBeTruthy();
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
    expect(screen.getByRole("button", { name: "Issue routes" })).toBeTruthy();
    fireEvent.click(within(routes).getByText("Customer 2"));
    expect(await screen.findByTestId("order-editor")).toBeTruthy();
  });

  it("an out-of-date plan says so on the plan card and on every route", async () => {
    stub({ orders: [order(1), order(2)], plan: { ...PLAN, out_of_date: true } });
    open();
    await screen.findByTestId("routes");
    expect(screen.getAllByText("Out of date").length).toBeGreaterThanOrEqual(3);   // flow card, plan card, the route
    expect(screen.getByRole("button", { name: "Re-plan" })).toBeTruthy();
  });

  it("warns before Issue when Smart left a rider without orders, and no longer after", async () => {
    const smart = { ...PLAN, mode: "smart", routes: [...PLAN.routes, { ...PLAN.routes[0], rider_id: "b", rider: "Rohan", stops: [] }] };
    stub({ orders: [order(1), order(2)], plan: smart });
    open();
    expect((await screen.findByTestId("uneven")).textContent).toContain("Smart gave Asha 2 of 2 orders and Rohan none.");
    expect(screen.getByRole("button", { name: "Issue routes" })).toBeTruthy();   // a warning, not a block
    cleanup();
    stub({ orders: [order(1), order(2)], plan: { ...smart, issued_at: "2026-12-24T09:00:00Z" } });
    open();
    await screen.findByTestId("routes");
    expect(screen.queryByTestId("uneven")).toBeNull();
  });

  it("closes an order as Not delivered only with a reason, and a closed order needs no pin", async () => {
    const sent = stub({ orders: [order(1), order(2, { ...FIX, status: "Not delivered", not_delivered_reason: "Shop closed" })],
      post: { "/orders/o1": (body) => json(200, order(1, { ...(body as object), version: 2 })) } });
    open();
    expect((await screen.findByRole("group", { name: "Round summary" })).textContent).toContain("2 ready");
    fireEvent.click(screen.getByRole("button", { name: "Edit Customer 1" }));
    expect(screen.queryByLabelText("Reason")).toBeNull();
    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "Not delivered" } });
    const reason = screen.getByLabelText<HTMLInputElement>("Reason");
    expect(reason.required).toBe(true);
    fireEvent.change(reason, { target: { value: "Refused" } });
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(sent.at(-1)?.body).toMatchObject({ version: 1, status: "Not delivered", not_delivered_reason: "Refused" }));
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
    expect(screen.getAllByRole("button", { name: "Import orders" })).toHaveLength(2);
  });
});

describe("Same-building stops", () => {
  it("grouping right after an order edit sends the edited order's new version, before the page has reloaded", async () => {
    const ref = (i: number) => ({ id: `o${i}`, order_code: `RW-${i}`, status: "Pending", version: 1, stop_group: null });
    let reads = 0;
    const sent = stub({
      orders: [order(1), order(2)],
      groups: () => (reads++ === 0 ? json(200, { groups: [], suggestions: [{ orders: [ref(1), ref(2)] }] }) : new Promise(() => {})),   // the reload never answers
      post: { "/orders/o1": () => json(200, order(1, { version: 2 })), "/stop-groups": () => json(200, { group: { orders: ["RW-1", "RW-2"] } }) },
    });
    open();
    fireEvent.click(await screen.findByRole("button", { name: /^Edit Customer 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Save details" }));
    await screen.findByText("Saved.");
    fireEvent.click(screen.getByRole("button", { name: "Group as one stop", hidden: true }));
    await waitFor(() => expect(sent.at(-1)!.body).toEqual({ orders: [{ id: "o1", version: 2 }, { id: "o2", version: 1 }] }));
  });
});

describe("Make plan and Issue routes", () => {
  const READY = { orders: [order(1), order(2)] };

  it("follows a run to its plan, then issues exactly the plan on screen, once", async () => {
    const over: Parameters<typeof stub>[0] = { ...READY };
    over.post = {
      "/optimize": () => { over.runs = [RUN]; return json(202, RUN); },
      "/issue": () => { over.plan = { ...PLAN, issued_at: "2026-12-22T09:00:00Z" }; return json(200, { ok: true }); },
    };
    const sent = stub(over);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Make plan" }));
    expect(((await screen.findByRole("button", { name: "Planning…" })) as HTMLButtonElement).disabled).toBe(true);
    over.runs = [{ ...RUN, state: "succeeded" }]; over.plan = PLAN;
    const issue = await screen.findByRole("button", { name: "Issue routes" }, { timeout: 4000 });
    expect(screen.getByText("Route ready")).toBeTruthy();
    fireEvent.click(issue); fireEvent.click(issue);
    expect((await screen.findByRole("link", { name: "Open Live" })).getAttribute("href")).toBe("/admin/live?round=r1");
    expect(screen.getByText("Route issued")).toBeTruthy();
    expect(sent.map((s) => [s.url.split("/").pop(), s.body])).toEqual([["optimize", { confirmed_far_pins: [] }], ["issue", { plan_version: 1 }]]);
  });

  it.each([["failed", "Plan failed"], ["stale", "Round changed during planning"], ["interrupted", "Planning interrupted"]])("a %s run says so with the server's reason, and planning can be tried again", async (state, title) => {
    stub({ ...READY, runs: [{ ...RUN, state, error: { code: "X", message: "The server's reason.", details: ["RW-1"] } }] });
    open();
    expect((await screen.findByTestId("plan-problem")).textContent).toBe(`${title}The server's reason.RW-1`);
    expect((screen.getByRole("button", { name: "Make plan" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("asks before planning with a pin far from a road, and sends back exactly what was shown", async () => {
    const far = [{ id: "o2", version: 1, order_code: "RW-2", distance_m: 241 }];
    let asked = 0;
    const over: Parameters<typeof stub>[0] = { ...READY };
    over.post = { "/optimize": () => asked++ === 0 ? json(409, { detail: { code: "PINS_FAR_FROM_ROAD", message: "far", details: [], far_pins: far } }) : (over.runs = [RUN], json(202, RUN)) };
    const sent = stub(over);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Make plan" }));
    expect((await screen.findByTestId("far-pins")).textContent).toContain("Customer 2241 m");
    expect(screen.queryByTestId("plan-problem")).toBeNull();
    const anyway = await screen.findByRole("button", { name: "Plan anyway" });
    await waitFor(() => { fireEvent.click(anyway); expect(sent).toHaveLength(2); });
    expect(sent[1].body).toEqual({ confirmed_far_pins: [{ id: "o2", version: 1 }] });
    expect(await screen.findByRole("button", { name: "Planning…" })).toBeTruthy();
  });
});

describe("Import sheet", () => {
  const row = (n: number, over: object = {}) => ({ row: n, values: { name: `Customer ${n}`, product: `Product ${n}` }, issues: [], location: null, ...over });
  const preview = (rows: object[], bad: number) => ({ id: "i1", state: "preview", filename: "customers-today.xlsx", expires_at: "", rows,
    summary: { file_errors: [], file_warnings: [], header_row: 1, mapping: {}, ignored_columns: [], total_rows: rows.length, rows_with_errors: bad, rows_with_warnings: 0, needs_pin: 0, can_commit: bad === 0 } });
  const choose = async () => fireEvent.change(await screen.findByLabelText("Excel file"), { target: { files: [new File(["x"], "customers-today.xlsx")] } });
  const upload = (p: object): Record<string, Reply> => ({ "/imports": () => json(201, p), "/commit": () => json(200, { round_id: "r1" }), "/i1": () => json(200, { ok: true }) });

  it("lists the rows of a valid file and imports all of them", async () => {
    const sent = stub({ rounds: [], post: upload(preview([row(2), row(3)], 0)) });
    open();
    await choose();
    expect(await screen.findByRole("heading", { name: "customers-today.xlsx" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Import 2" }));
    await waitFor(() => expect(screen.queryByTestId("import-sheet")).toBeNull());
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual(["POST /api/admin/imports", "POST /api/admin/imports/i1/commit"]);   // and never discarded
    expect(sent[1].body).toEqual({ partial: false });
  });

  it("with invalid rows, names them first and imports the rest only by a button that says what it skips", async () => {
    const sent = stub({ post: upload(preview([row(2), row(3, { issues: [{ severity: "error", field: "product", message: "Product is missing." }] })], 1)) });
    open();
    await choose();
    expect((await screen.findAllByTestId("import-row"))[0].textContent).toContain("Row 3: Product is missing.");
    expect(screen.getByText("2 rows found · 1 with errors")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Import 1, skip 1" }));
    await waitFor(() => expect(sent.at(-1)!.body).toEqual({ partial: true }));
  });

  it("closing without importing discards the uploaded preview once", async () => {
    const sent = stub({ post: upload(preview([row(2)], 0)) });
    open();
    await choose();
    await screen.findByRole("button", { name: "Import 1" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1));
  });

  it("skipped rows wait in a queue with their row number and reason, and a row is fixed in a drawer", async () => {
    const over: Parameters<typeof stub>[0] = { orders: [order(1)], skipped: [{ row: 5, reasons: ["Product is missing."] }] };
    over.post = { "/skipped-rows/5": () => { over.skipped = []; return json(201, order(5)); } };
    const sent = stub(over);
    open();
    expect((await screen.findByTestId("skipped-rows")).textContent).toContain("Row 5 Product is missing.");
    expect(screen.getByRole("button", { name: "Make plan" })).toBeTruthy();        // the admin chose to skip it: planning is not held up
    fireEvent.click(screen.getByRole("button", { name: "Fix row 5" }));
    for (const [name, value] of [["Name", "Customer 5"], ["Product", "Lamp"], ["Quantity", "4"], ["Place", "A"], ["Contact", "9876543210"]]) fireEvent.change(await screen.findByLabelText(name), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Add order" }));
    await waitFor(() => expect(screen.queryByTestId("skipped-rows")).toBeNull());
    expect(sent[0].body).toEqual({ customer_name: "Customer 5", product: "Lamp", quantity: "4", place: "A", contact: "9876543210", location_link: "", instructions: "" });
  });
});
