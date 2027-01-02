import { useCallback, useEffect, useState } from "react";
import type { Photo } from "../photo";
import { ApiError, type DeliveryItem, type DeliveryView, type Status, type StatusResult } from "../api";

// The rider's status changes on their way to the server (step 2B). A change is written to the phone BEFORE it is sent and leaves the
// phone only when the server has answered it, so neither a reload nor a lost answer loses it. The server knows each change by its
// `op_id` and applies it once. The queue outlives a log-out and waits for the same rider. It keeps no customer detail except the photo
// of a delivery, which travels inside its change and leaves the phone with it.

export interface Change {
  username: string;
  op_id: string;
  order_id: string;
  order_code: string;
  status: Status;
  version: number | null;   // the order version it is based on; null: whatever the change before it on the same order leads to
  photo?: Photo;            // the proof of a Completed
  refused?: true;           // the server said no: shown as "Not saved" until the rider retries or dismisses it
}

let memory: Change[] = [];
const acked = new Map<string, number>();   // order versions our own saved changes led to, until the screen has caught up

/** Read and change the queue in one transaction. Without a secure context (the plain-HTTP test address) it lives in memory only. */
export async function update(change: (q: Change[]) => Change[] = (q) => q): Promise<Change[]> {
  if (typeof indexedDB === "undefined" || !window.isSecureContext) return (memory = change(memory));
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("routewise-queue", 1);
    req.onupgradeneeded = () => { req.result.createObjectStore("queue"); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<Change[]>((resolve, reject) => {
      const tx = db.transaction("queue", "readwrite", { durability: "strict" });   // on the disk before we say so
      const store = tx.objectStore("queue");
      let next: Change[] = [];
      const got = store.get("changes");
      got.onsuccess = () => { next = change(got.result ?? []); store.put(next, "changes"); };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// crypto.randomUUID needs a secure context, which the plain-HTTP test address is not.
const newId = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

/** Queue one tap. The server lets a rider complete only a Pending order, so completing a Postponed one is two changes. */
export function enqueue(username: string, item: DeliveryItem, target: Status, photo?: Photo): Promise<Change[]> {
  const steps: Status[] = item.status === "Postponed" && target === "Completed" ? ["Pending", "Completed"] : [target];
  return update((all) => {
    const q = all.filter((c) => !(c.refused && c.username === username && c.order_id === item.id));   // a new tap answers an old "Not saved"
    const waiting = q.some((c) => c.username === username && c.order_id === item.id);
    return [...q, ...steps.map((status, i): Change => ({
      username, op_id: newId(), order_id: item.id, order_code: item.order_code, status,
      version: waiting || i > 0 ? null : Math.max(item.version, acked.get(item.id) ?? 0),
      ...(status === "Completed" && photo && { photo }),
    }))];
  });
}

export interface Synced { queue: Change[]; saved: { change: Change; result: StatusResult }[]; refused: number; error: unknown; }

/** Send this rider's changes in order, one at a time and from one tab at a time. The first one without an answer stops the run and stays. */
export async function sync(username: string, send: (c: Change) => Promise<StatusResult>): Promise<Synced> {
  const out: Synced = { queue: await update(), saved: [], refused: 0, error: null };   // storage that cannot be read throws: nothing may be called saved then
  const run = async () => {
    for (;;) {
      out.queue = await update();
      const next = out.queue.find((c) => c.username === username && !c.refused);
      if (!next) return;
      const same = (c: Change) => c.username === username && c.order_id === next.order_id && !c.refused;
      try {
        const result = await send(next);
        acked.set(next.order_id, result.version);
        await update((q) => {
          const rest = q.filter((c) => c.op_id !== next.op_id);
          const following = rest.find(same);
          return rest.map((c) => (c === following ? { ...c, version: result.version } : c));
        });
        out.saved.push({ change: next, result });
      } catch (e) {
        if (!(e instanceof ApiError && [404, 409, 422].includes(e.status))) throw e;
        // Refused: what the rider tapped after it on this order was built on it. The last of them is what they wanted.
        await update((q) => [...q.filter((c) => !same(c)), { ...(q.filter(same).at(-1) ?? next), refused: true }]);
        out.refused += 1;
      }
    }
  };
  try { await (navigator.locks ? navigator.locks.request("rw-queue", run) : run()); } catch (e) { out.error = e; }
  return out;
}

/** The view with this rider's unsent changes applied, as the server will show it. A Completed order stays Completed. */
export function withQueue(view: DeliveryView, unsent: Change[]): DeliveryView {
  const target = new Map(unsent.map((c) => [c.order_id, c.status]));   // the last one wins
  const moved: DeliveryItem[] = [];
  const stays = (o: DeliveryItem) => {
    const to = target.get(o.id) ?? o.status;
    if (to !== o.status) moved.push({ ...o, status: to });
    return to === o.status;
  };
  const sequence = view.sequence.map((s) => { const orders = s.orders.filter(stays); return { ...s, orders, customers: orders.length }; }).filter((s) => s.orders.length > 0);
  const [unsequenced, postponed] = [view.unsequenced.filter(stays), view.postponed.filter(stays)];
  const now = (status: Status) => moved.filter((o) => o.status === status);
  return { ...view, sequence, unsequenced: [...unsequenced, ...now("Pending")], postponed: [...postponed, ...now("Postponed")], completed: [...view.completed, ...now("Completed")] };
}

/** This rider's part of the queue, for the screen. */
export function useQueue(username: string) {
  const [queue, setQueue] = useState<Change[]>([]);
  const show = useCallback((q: Change[]) => setQueue(q.filter((c) => c.username === username)), [username]);
  useEffect(() => { update().then(show, () => undefined); }, [show]);
  const unsent = queue.filter((c) => !c.refused);
  return { unsent, refused: queue.filter((c) => c.refused), count: new Set(unsent.map((c) => c.order_id)).size, show };
}
