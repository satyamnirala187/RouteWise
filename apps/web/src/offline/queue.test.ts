import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type DeliveryItem, type DeliveryView, type Status, type StatusResult } from "../api";
import { enqueue, sync, update, withQueue, type Change } from "./queue";

// jsdom has no IndexedDB: the queue is in memory here. The stored one is tested in the browser (fastapi-offline-queue.spec.ts).
let n = 0;
const item = (status: Status, version = 5): DeliveryItem => ({ id: `o${n}`, order_code: `RW-${n}`, customer_name: "Asha Rao", product: "Lamp", quantity: 1, contact: "9876543210", instructions: "Gate 2",
  status, version, location: { lat: 28.69, lng: 77.21 }, location_issue: null });
const ok = (version: number) => ({ changed: true, version, order: null, view: null }) as StatusResult;
const queue = () => update();
beforeEach(async () => { n += 1; await update(() => []); });

describe("the queue of status changes", () => {
  it("keeps the order and the status, and no customer detail", async () => {
    await enqueue("asha", item("Pending"), "Completed");
    const [c] = await queue();
    expect(Object.keys(c).sort()).toEqual(["op_id", "order_code", "order_id", "status", "username", "version"]);
    expect(c).toMatchObject({ username: "asha", order_code: `RW-${n}`, status: "Completed", version: 5 });
    expect(c.op_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("keeps the photo with its Completed until the server has it, also when it was refused", async () => {
    const photo = { image: "/9j/AAAA", taken_at: "2027-01-02T09:00:00Z", lat: 28.69, lng: 77.21, accuracy_m: 9 };
    await enqueue("asha", item("Postponed"), "Completed", photo);
    expect((await queue()).map((c) => [c.status, c.photo])).toEqual([["Pending", undefined], ["Completed", photo]]);
    await sync("asha", () => Promise.reject(new ApiError(409, "x")));
    expect(await queue()).toMatchObject([{ status: "Completed", refused: true, photo }]);   // Retry sends the same photo
    await enqueue("asha", item("Pending"), "Completed", photo);
    await sync("asha", async () => ok(7));
    expect(await queue()).toEqual([]);
  });

  it("sends a rider's own changes in order, each based on what the one before it led to", async () => {
    const o = item("Pending");
    await enqueue("asha", o, "Postponed");
    await enqueue("bilal", item("Pending"), "Completed");
    await enqueue("asha", { ...o, status: "Postponed" }, "Completed");
    const sent: [Status, number | null][] = [];
    let version = 5;
    const out = await sync("asha", async (c) => { sent.push([c.status, c.version]); return ok((version += 1)); });
    expect(sent).toEqual([["Postponed", 5], ["Pending", 6], ["Completed", 7]]);
    expect([out.saved.length, out.refused, out.error]).toEqual([3, 0, null]);
    expect((await queue()).map((c) => c.username)).toEqual(["bilal"]);
  });

  it("a tap right after a save uses the saved version, even if the screen still has the older one", async () => {
    const o = item("Pending");
    await enqueue("asha", o, "Postponed");
    await sync("asha", async () => ok(6));
    expect((await enqueue("asha", { ...o, status: "Postponed" }, "Pending"))[0].version).toBe(6);
  });

  it("without an answer the change stays, with the same id, and nothing after it is sent", async () => {
    await enqueue("asha", item("Pending"), "Completed");
    const id = (await queue())[0].op_id;
    const second = { ...item("Pending"), id: "other" };
    await enqueue("asha", second, "Completed");
    for (const failure of [new TypeError("Failed to fetch"), new ApiError(503, "x"), new ApiError(401, "x"), new ApiError(403, "x")]) {
      const send = vi.fn(() => Promise.reject(failure));
      const out = await sync("asha", send);
      expect(out.error).toBe(failure);
      expect(send).toHaveBeenCalledTimes(1);
    }
    expect((await queue()).map((c) => c.op_id)[0]).toBe(id);
    expect(await queue()).toHaveLength(2);
  });

  it("a refused change becomes one 'not saved' with the status the rider wanted last; other orders go on; a new tap replaces it", async () => {
    const o = item("Postponed");
    await enqueue("asha", o, "Completed");   // Pending, then Completed
    await enqueue("asha", { ...item("Pending"), id: "other", order_code: "RW-X" }, "Completed");
    const out = await sync("asha", async (c) => { if (c.order_id === o.id) throw new ApiError(409, "changed", { code: "order_changed" }); return ok(9); });
    expect([out.refused, out.saved.map((s) => s.change.order_code)]).toEqual([1, ["RW-X"]]);
    expect(await queue()).toMatchObject([{ order_id: o.id, status: "Completed", refused: true }]);
    expect((await sync("asha", async () => { throw new Error("nothing may be sent"); })).error).toBeNull();
    const again = await enqueue("asha", { ...o, status: "Pending", version: 8 }, "Completed");
    expect(again).toMatchObject([{ status: "Completed", version: 8 }]);
    expect(again[0].refused).toBeUndefined();
  });
});

describe("the view with unsent changes", () => {
  const at = (id: string, status: Status) => ({ ...item(status), id });
  const stop = (seq: number, ...orders: DeliveryItem[]) => ({ seq, orders, customers: orders.length, shared: orders.length > 1, location: null, location_issue: null });
  const view = { sequence: [stop(1, at("a", "Pending"), at("b", "Pending")), stop(2, at("c", "Pending"))], unsequenced: [], postponed: [at("p", "Postponed")], completed: [at("d", "Completed")] } as unknown as DeliveryView;
  const c = (order_id: string, status: Status) => ({ order_id, status }) as Change;
  const shape = (v: DeliveryView) => [v.sequence.map((s) => [s.seq, s.customers, ...s.orders.map((o) => o.id)]), v.unsequenced.map((o) => o.id), v.postponed.map((o) => o.id), v.completed.map((o) => o.id)];

  it("moves each order to where its last change puts it", () => {
    expect(shape(withQueue(view, []))).toEqual(shape(view));
    const v = withQueue(view, [c("a", "Completed"), c("c", "Postponed"), c("p", "Pending")]);
    expect(shape(v)).toEqual([[[1, 1, "b"]], ["p"], ["c"], ["d", "a"]]);
    expect(v.completed[1].status).toBe("Completed");
  });

  it("a postponed order that is returned again keeps its place, and a Completed one never comes back", () => {
    expect(shape(withQueue(view, [c("a", "Postponed"), c("a", "Pending"), c("d", "Postponed")]))).toEqual(shape(view));
  });
});
