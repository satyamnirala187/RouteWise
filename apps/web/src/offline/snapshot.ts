import type { DeliveryView } from "../api";

// The rider's saved route (step 2A): one record in IndexedDB, for reading without a connection. It is written only from the
// server's own snapshot, and there is never more than one rider's on a phone: any log-in deletes it first (api.ts).

export interface SavedRoute { username: string; rider_name: string; rounds: DeliveryView[]; saved_at: number; }
export const MAX_AGE_MS = 18 * 60 * 60_000;   // D09: 18 hours after the last save

const DB = "routewise";
const STORE = "snapshot";
let latest = 0;   // the newest save or delete; an older save that answers late is dropped

/** Without `create`, a missing database stays missing. */
function open(create: boolean): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (create) req.result.createObjectStore(STORE); else req.transaction!.abort(); };
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(create: boolean, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open(create);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }   // never left open: an open connection would hold up a delete
}

/** Save what `load` returns. A failure keeps the previous save, which says how old it is. */
export async function saveRoute(load: () => Promise<Omit<SavedRoute, "saved_at">>): Promise<void> {
  if (typeof indexedDB === "undefined" || !window.isSecureContext) return;   // no secure context, no offline start: nothing to save for
  const mine = ++latest;
  try {
    const route = await load();
    if (mine !== latest) return;
    if (route.rounds.length === 0) deleteRoute();
    else await run(true, "readwrite", (s) => s.put({ ...route, saved_at: Date.now() }, "route"));
  } catch { /* the previous save stays */ }
}

/** The saved route, or null. One that is too old, or from the future (the clock was moved), is deleted. */
export async function readRoute(): Promise<SavedRoute | null> {
  try {
    const route = await run<SavedRoute | undefined>(false, "readonly", (s) => s.get("route"));
    const age = route ? Date.now() - route.saved_at : 0;
    if (route && age >= 0 && age < MAX_AGE_MS) return route;
    if (route) deleteRoute();
  } catch { /* nothing saved, or storage is blocked */ }
  return null;
}

export function deleteRoute(): void {
  latest++;
  try { indexedDB.deleteDatabase(DB); } catch { /* no storage: nothing was saved */ }
}

// A log-out the server has not confirmed. Its cookie is HttpOnly, so only the server can end the session: the next start does.
const LOGOUT = "rw-logout";
export const logoutPending = (): boolean => { try { return localStorage.getItem(LOGOUT) !== null; } catch { return false; } };
export function setLogoutPending(on: boolean): void {
  try { if (on) localStorage.setItem(LOGOUT, "1"); else localStorage.removeItem(LOGOUT); } catch { /* storage is blocked */ }
}
