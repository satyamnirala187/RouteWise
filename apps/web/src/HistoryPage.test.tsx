import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HistoryPage from "./pages/HistoryPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const A = { id: "a", label: "Today · Evening", orders: 4, completed: 2, not_delivered: 1 };
const B = { id: "b", label: "Yesterday · Morning", orders: 1, completed: 1, not_delivered: 0 };
const rows = (id: string) => id === "a"
  ? [{ id: "1", time: "18:12", customer: "Ananya Sharma", rider: "Asha", status: "Completed", photo: { time: "18:10", lat: null, lng: null, accuracy_m: null } }, { id: "2", time: null, customer: "Old Customer", rider: "Rohan", status: "Completed" },
     { id: "3", time: null, customer: "Rahul Verma", rider: null, status: "Postponed" }, { id: "5", time: null, customer: "Meera Nair", rider: "Asha", status: "Not delivered", reason: "Shop closed" }]
  : [{ id: "4", time: "09:05", customer: "Priya Singh", rider: "Asha", status: "Completed" }];
const calls: string[] = [];
function stub(opts: { fail?: boolean } = {}) {
  calls.length = 0;
  vi.stubGlobal("fetch", (url: string) => {
    calls.push(url);
    if (opts.fail) return json(500, { detail: "boom" });
    const m = url.match(/^\/api\/admin\/history\/(\w+)\/deliveries/);
    if (m) return json(200, { round: m[1] === "a" ? A : B, truncated: false, rows: rows(m[1]) });
    return json(200, url.includes("q=priya") ? [B] : [A, B]);
  });
}
const open = (onUnauthorized = () => {}) => render(<HistoryPage onUnauthorized={onUnauthorized} />);

describe("History page", () => {
  it("lists rounds, shows the first round's deliveries, and never invents a missing time", async () => {
    stub();
    open();
    const table = await screen.findByTestId("deliveries");
    const body = within(table).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(body).toEqual(["18:12Ananya SharmaRider: AshaCompleted18:10No location", "—Old CustomerRider: RohanCompleted", "—Rahul VermaRider: —Postponed", "—Meera NairRider: AshaNot deliveredShop closed"]);   // a missing time or rider shows a dash
    expect(within(table).getAllByRole("img").map((i) => i.getAttribute("src"))).toEqual(["/api/admin/orders/1/photo"]);
    expect(screen.getByText("2 / 4 completed · 1 not delivered")).toBeTruthy();
    expect(within(screen.getByTestId("rounds")).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Today · Evening4 orders · 2 completed · 1 not delivered", "Yesterday · Morning1 orders · 1 completed"]);
  });

  it("selecting another round loads its rows", async () => {
    stub();
    open();
    await screen.findByTestId("deliveries");
    fireEvent.click(screen.getByRole("button", { name: /Yesterday · Morning/ }));
    expect(await screen.findByText("Priya Singh")).toBeTruthy();
    expect(screen.queryByText("Ananya Sharma")).toBeNull();
  });

  it("search asks the server, after a pause, with the text URL-encoded", async () => {
    stub();
    open();
    await screen.findByTestId("deliveries");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "priya" } });
    expect(await screen.findByText("Priya Singh")).toBeTruthy();
    expect(calls.filter((c) => c.includes("q="))).toContain("/api/admin/history?q=priya");
    expect(screen.queryByRole("button", { name: /Today · Evening/ })).toBeNull();
  });

  it("a failed load says so and 'Try again' loads it", async () => {
    stub({ fail: true });
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    stub();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("deliveries")).toBeTruthy());
  });

  it("a 401 hands over to the sign-in flow instead of showing an error", async () => {
    const out = vi.fn();
    vi.stubGlobal("fetch", () => json(401, { detail: "Not signed in" }));
    open(out);
    await waitFor(() => expect(out).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
