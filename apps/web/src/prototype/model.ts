// PROTOTYPE ONLY (Step 2A). Everything here is synthetic and lives in memory: no API call, no storage, nothing is sent.
// The workspace screens read this model; the pure functions below hold the logic that decides what each screen says.
import type { ConfirmationState, Status, Vehicle } from "../api";

export type TabId = "overview" | "orders" | "riders" | "plan" | "live";
export const TABS: { id: TabId; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "orders", label: "Orders" }, { id: "riders", label: "Riders" },
  { id: "plan", label: "Plan" }, { id: "live", label: "Live" },
];

export type Pin = "ok" | "outside" | "needs_pin";
export interface POrder {
  id: string; code: string; row: number; name: string; product: string; contact: string;
  status: Status; riderId: string | null; pin: Pin; group: string | null; samePinWith: string | null;
}
/** A row of the fix queue. `imported: false` is a rejected row (its order does not exist yet); `severity: "error"` blocks planning. */
export interface FixItem { id: string; row: number; name: string; severity: "error" | "warning"; message: string; imported: boolean; orderId?: string }
export type AccountState = "active" | "invited" | "deactivated";
export interface PRider {
  id: string; name: string; username: string; vehicle: Vehicle; capacity: number; account: AccountState;
  inRound: boolean; confirmation: ConfirmationState; lastSeenMin: number | null;  // minutes since the rider last reached the server
}
export interface Snap { orderCode: string; meters: number; confirmed: boolean }
export type PlanState = "none" | "ready" | "issued" | "out_of_date";
export interface RiderPlan { stops: number; km: number; minutes: number }
export interface PPlan { state: PlanState; snaps: Snap[]; perRider: Record<string, RiderPlan>; note?: string }
export interface ProtoState {
  scenario: ScenarioId; roundName: string; fileName: string; totalRows: number;
  orders: POrder[]; fixQueue: FixItem[]; riders: PRider[]; plan: PPlan;
  lastUpdated: number; stale: boolean;   // epoch ms of the last (simulated) live read; stale = the read is failing
}

export const SNAP_CONFIRM_M = 200;  // a pin that snaps further than this to the road needs the admin's confirmation (prototype rule)

// ---- derivations (pure; unit-tested) ----------------------------------------------------------------------------------

export type Check = { id: "orders" | "riders" | "destinations" | "plan"; label: string; status: "done" | "blocked" | "warning" | "pending"; detail: string; tab: TabId };

const participating = (s: ProtoState) => s.riders.filter((r) => r.inRound);
const pinBlockers = (s: ProtoState) => s.orders.filter((o) => o.pin !== "ok").length;
export const rejectedRows = (s: ProtoState) => s.fixQueue.filter((f) => !f.imported && f.severity === "error").length;
export const orderBlockers = (s: ProtoState) => rejectedRows(s) + pinBlockers(s);
export const warningCount = (s: ProtoState) => s.fixQueue.filter((f) => f.severity === "warning").length;
export const accountBlockers = (s: ProtoState) => participating(s).filter((r) => r.account !== "active").length;
export const unconfirmed = (s: ProtoState) => participating(s).filter((r) => r.account === "active" && r.confirmation !== "confirmed").length;
export const unconfirmedSnaps = (s: ProtoState) => s.plan.snaps.filter((x) => !x.confirmed).length;
export const planBlockers = (s: ProtoState) => orderBlockers(s) + accountBlockers(s) + unconfirmed(s);
export const canGenerate = (s: ProtoState) => planBlockers(s) === 0;
/** Issuing needs a ready plan and every snap over the limit confirmed. */
export const canIssue = (s: ProtoState) => s.plan.state === "ready" && unconfirmedSnaps(s) === 0;

export function readiness(s: ProtoState): Check[] {
  const ob = orderBlockers(s), ab = accountBlockers(s), un = unconfirmed(s), ps = participating(s);
  const planStatus: Check["status"] = s.plan.state === "issued" ? "done" : s.plan.state === "out_of_date" ? "blocked"
    : s.plan.state === "ready" ? (unconfirmedSnaps(s) > 0 ? "warning" : "pending") : "pending";
  const planDetail = { none: planBlockers(s) ? "Waiting on the items above." : "Ready to generate.",
    ready: unconfirmedSnaps(s) ? `${unconfirmedSnaps(s)} pin snap(s) over ${SNAP_CONFIRM_M} m need your confirmation.` : "Generated. Issue it to riders.",
    issued: "Issued to riders.", out_of_date: s.plan.note ?? "Something changed after it was issued." }[s.plan.state];
  return [
    { id: "orders", label: "Orders valid", status: ob ? "blocked" : "done", tab: "orders",
      detail: ob ? `${ob} order(s) need a fix before planning.` : `All ${s.orders.length} orders have a valid pin.${warningCount(s) ? ` ${warningCount(s)} warning(s) to check.` : ""}` },
    { id: "riders", label: "Riders ready", status: ab ? "blocked" : "done", tab: "riders",
      detail: ab ? `${ab} of ${ps.length} riders cannot take part yet (invited or deactivated).` : `${ps.length} riders have active accounts.` },
    { id: "destinations", label: "Destinations confirmed", status: un ? "blocked" : ab ? "pending" : "done", tab: "riders",
      detail: un ? `${un} rider(s) have not confirmed their destination.` : ab ? "Waiting for rider accounts." : "Every participating rider has confirmed." },
    { id: "plan", label: "Plan generated and issued", status: planStatus, tab: "plan", detail: planDetail },
  ];
}

export type RoundStatus = { label: string; tone: "neutral" | "warn" | "ok" | "bad" };
export function roundStatus(s: ProtoState): RoundStatus {
  if (s.plan.state === "issued") return { label: s.stale ? "Live · data stale" : "Live", tone: s.stale ? "warn" : "ok" };
  if (s.plan.state === "out_of_date") return { label: "Plan out of date", tone: "bad" };
  if (s.plan.state === "ready") return { label: "Plan ready", tone: "warn" };
  return planBlockers(s) ? { label: "Setting up", tone: "warn" } : { label: "Ready to plan", tone: "neutral" };
}

export type Next = { kind: "go" | "generate" | "issue" | "reoptimize"; label: string; tab: TabId; why: string };
/** The one thing to do now, in the order the work has to happen. */
export function nextAction(s: ProtoState): Next {
  const ob = orderBlockers(s), ab = accountBlockers(s), un = unconfirmed(s);
  if (s.plan.state === "out_of_date") return { kind: "reoptimize", label: "Re-optimize routes", tab: "plan", why: s.plan.note ?? "The issued plan no longer matches the orders." };
  if (s.plan.state === "issued") return { kind: "go", label: "Open live view", tab: "live", why: "The plan is issued. Watch progress and exceptions." };
  if (ob) return { kind: "go", label: `Fix ${ob} order${ob > 1 ? "s" : ""}`, tab: "orders", why: "Planning is blocked until these orders have a valid pin." };
  if (ab) return { kind: "go", label: `Sort out ${ab} rider account${ab > 1 ? "s" : ""}`, tab: "riders", why: "These riders are invited or deactivated and cannot take part." };
  if (un) return { kind: "go", label: `Chase ${un} confirmation${un > 1 ? "s" : ""}`, tab: "riders", why: "Planning needs every rider's confirmed destination." };
  if (s.plan.state === "none") return { kind: "generate", label: "Generate plan", tab: "plan", why: "Everything is ready." };
  if (unconfirmedSnaps(s)) return { kind: "go", label: "Review pin snaps", tab: "plan", why: `${unconfirmedSnaps(s)} pin(s) snapped over ${SNAP_CONFIRM_M} m to the road.` };
  return { kind: "issue", label: "Issue plan to riders", tab: "plan", why: "The plan is ready and every snap is confirmed." };
}

export function filterOrders(orders: POrder[], q: { query: string; status: Status | "All" }): POrder[] {
  const t = q.query.trim().toLowerCase();
  return orders.filter((o) => (q.status === "All" || o.status === q.status) && (!t || `${o.code} ${o.name} ${o.product} ${o.contact}`.toLowerCase().includes(t)));
}

/** One plain sentence per rider: the only status the Riders page shows. */
export function riderStatus(r: PRider): { text: string; tone: "ok" | "warn" | "bad" } {
  if (r.account === "deactivated") return { text: "Deactivated", tone: "bad" };
  if (r.account === "invited") return { text: "Invited, has not signed in yet", tone: "warn" };
  if (!r.inRound) return { text: "Not in this round", tone: "warn" };
  if (r.confirmation === "outdated") return { text: "Destination changed, needs confirming", tone: "warn" };
  if (r.confirmation !== "confirmed") return { text: "Waiting for destination confirmation", tone: "warn" };
  return { text: "Ready", tone: "ok" };
}

export interface RiderLive { rider: PRider; pending: number; postponed: number; completed: number; total: number; idle: boolean }
export interface LiveSummary { pending: number; postponed: number; completed: number; total: number; exceptions: { id: string; text: string; tone: "warn" | "bad" }[]; riders: RiderLive[] }
export const IDLE_MIN = 30;
/** Exceptions come first: postponed orders and riders silent for IDLE_MIN+ minutes with work left. Completed work never hides them. */
export function liveSummary(s: ProtoState): LiveSummary {
  const by = (id: string, st: Status) => s.orders.filter((o) => o.riderId === id && o.status === st).length;
  const riders = participating(s).map((r): RiderLive => {
    const pending = by(r.id, "Pending"), postponed = by(r.id, "Postponed"), completed = by(r.id, "Completed");
    return { rider: r, pending, postponed, completed, total: pending + postponed + completed, idle: (r.lastSeenMin ?? 0) >= IDLE_MIN && pending > 0 };
  });
  const exceptions: LiveSummary["exceptions"] = [];
  for (const r of riders) if (r.idle) exceptions.push({ id: `idle-${r.rider.id}`, tone: "bad", text: `${r.rider.name} has not reached the server for ${r.rider.lastSeenMin} min and still has ${r.pending} Pending.` });
  for (const o of s.orders.filter((x) => x.status === "Postponed")) {
    const n = s.riders.find((r) => r.id === o.riderId)?.name ?? "A rider";
    exceptions.push({ id: `post-${o.id}`, tone: "warn", text: `${o.code} (${o.name}) was postponed by ${n}.` });
  }
  riders.sort((a, b) => Number(b.idle) - Number(a.idle) || b.postponed - a.postponed || a.rider.name.localeCompare(b.rider.name));
  const sum = (k: "pending" | "postponed" | "completed") => riders.reduce((n, r) => n + r[k], 0);
  return { pending: sum("pending"), postponed: sum("postponed"), completed: sum("completed"), total: riders.reduce((n, r) => n + r.total, 0), exceptions, riders };
}

// ---- mock actions (pure) ----------------------------------------------------------------------------------------------

/** Mock planning: fill riders in order up to their capacity. Distance and time are a made-up formula, labelled as such in the UI. */
export function generatePlan(s: ProtoState): ProtoState {
  if (!canGenerate(s)) return s;
  const riders = participating(s);
  const left = new Map(riders.map((r) => [r.id, r.capacity]));
  const orders = s.orders.map((o) => {
    if (o.status !== "Pending") return o;
    const r = riders.find((x) => (left.get(x.id) ?? 0) > 0);
    if (!r) return { ...o, riderId: null };
    left.set(r.id, left.get(r.id)! - 1);
    return { ...o, riderId: r.id };
  });
  const perRider = Object.fromEntries(riders.map((r) => {
    const stops = orders.filter((o) => o.riderId === r.id).length;
    return [r.id, { stops, km: Math.round(stops * 1.1 * 10) / 10, minutes: stops * 4 }];
  }));
  const snaps = orders.filter((o) => o.pin === "ok").slice(6, 8).map((o, i) => ({ orderCode: o.code, meters: i ? 410 : 340, confirmed: false }));
  return { ...s, orders, plan: { state: "ready", snaps, perRider } };
}
export const issuePlan = (s: ProtoState): ProtoState => (canIssue(s) ? { ...s, plan: { ...s.plan, state: "issued" }, lastUpdated: Date.now() } : s);
export const confirmSnap = (s: ProtoState, code: string): ProtoState =>
  ({ ...s, plan: { ...s.plan, snaps: s.plan.snaps.map((x) => (x.orderCode === code ? { ...x, confirmed: true } : x)) } });
export const renameRound = (s: ProtoState, name: string): ProtoState => (name.trim() ? { ...s, roundName: name.trim().slice(0, 80) } : s);

/** Fixing a queue item: a rejected row becomes an order; a pin problem becomes a good pin. An issued plan is then out of date. */
export function fixItem(s: ProtoState, id: string): ProtoState {
  const item = s.fixQueue.find((f) => f.id === id);
  if (!item) return s;
  let orders = s.orders;
  if (!item.imported) {
    const n = orders.length + 1;
    orders = [...orders, { id: `o${100 + item.row}`, code: `RW-${2000 + n}`, row: item.row, name: item.name, product: "Synthetic parcel", contact: "0000003 0099", status: "Pending", riderId: null, pin: "ok", group: null, samePinWith: null }];
  } else if (item.orderId) orders = orders.map((o) => (o.id === item.orderId ? { ...o, pin: "ok" } : o));
  const stale = s.plan.state === "issued" || s.plan.state === "ready";
  return { ...s, orders, fixQueue: s.fixQueue.filter((f) => f.id !== id),
    plan: stale ? { ...s.plan, state: "out_of_date", note: `${item.name} (row ${item.row}) was fixed after the plan was made.` } : s.plan };
}
export const assignOrders = (s: ProtoState, ids: string[], riderId: string): ProtoState =>
  ({ ...s, orders: s.orders.map((o) => (ids.includes(o.id) && o.status === "Pending" ? { ...o, riderId } : o)) });
export const groupOrders = (s: ProtoState, a: string, b: string): ProtoState =>
  ({ ...s, orders: s.orders.map((o) => (o.id === a || o.id === b ? { ...o, group: `g-${a}-${b}` } : o)) });
export const patchOrder = (s: ProtoState, id: string, p: Partial<Pick<POrder, "name" | "product" | "contact" | "status">>): ProtoState =>
  ({ ...s, orders: s.orders.map((o) => (o.id === id ? { ...o, ...p } : o)) });
export const patchRider = (s: ProtoState, id: string, p: Partial<PRider>): ProtoState =>
  ({ ...s, riders: s.riders.map((r) => (r.id === id ? { ...r, ...p } : r)) });
export const pendingOf = (s: ProtoState, riderId: string) => s.orders.filter((o) => o.riderId === riderId && o.status === "Pending").length;
export function inviteRider(s: ProtoState, name: string, username: string, vehicle: Vehicle): ProtoState {
  const n = name.trim(), u = username.trim().toLowerCase();
  if (!n || !/^[a-z0-9_]{3,30}$/.test(u) || s.riders.some((r) => r.username === u)) return s;
  return { ...s, riders: [...s.riders, { id: `r${s.riders.length + 1}`, name: n, username: u, vehicle, capacity: 8, account: "invited", inRound: true, confirmation: "not_confirmed", lastSeenMin: null }] };
}

// ---- scenarios --------------------------------------------------------------------------------------------------------

export type ScenarioId = "attention" | "ready" | "plan_ready" | "issued" | "out_of_date" | "offline";
export const SCENARIOS: { id: ScenarioId; label: string }[] = [
  { id: "attention", label: "Setting up: needs attention" }, { id: "ready", label: "Ready to plan" }, { id: "plan_ready", label: "Plan ready (snap warning)" },
  { id: "issued", label: "Plan issued: live" }, { id: "out_of_date", label: "Plan out of date" }, { id: "offline", label: "Live: stale / offline" },
];

const NAMES = ["Anil", "Bhavna", "Chirag", "Divya", "Esha", "Farid", "Geeta", "Harsh", "Ira", "Jatin", "Kavya", "Lakshman", "Meera", "Nikhil", "Om", "Pooja", "Qadir", "Rhea", "Sunil", "Tara", "Uma"];
const mkOrders = (n: number): POrder[] => Array.from({ length: n }, (_, i) => ({
  id: `o${i + 1}`, code: `RW-${2001 + i}`, row: i + 2, name: `${NAMES[i % NAMES.length]} Sample`, product: `Synthetic parcel ${i + 1}`,
  contact: `0000003 ${String(i + 1).padStart(4, "0")}`, status: "Pending", riderId: null, pin: "ok", group: null, samePinWith: null,
}));
const riders = (): PRider[] => [
  { id: "r1", name: "Asha", username: "asha_sample", vehicle: "scooter", capacity: 9, account: "active", inRound: true, confirmation: "confirmed", lastSeenMin: 2 },
  { id: "r2", name: "Bilal", username: "bilal_sample", vehicle: "bike", capacity: 8, account: "active", inRound: true, confirmation: "confirmed", lastSeenMin: 5 },
  { id: "r3", name: "Chitra", username: "chitra_sample", vehicle: "scooter", capacity: 8, account: "active", inRound: true, confirmation: "confirmed", lastSeenMin: 3 },
  { id: "r4", name: "Dev", username: "dev_sample", vehicle: "bike", capacity: 8, account: "deactivated", inRound: false, confirmation: "not_confirmed", lastSeenMin: 4000 },
];
const flag = (o: POrder, id: string, severity: FixItem["severity"], message: string): FixItem =>
  ({ id, row: o.row, name: o.name, severity, imported: true, orderId: o.id, message });
const NOW = Date.parse("2026-12-22T14:32:00+05:30");

function base(scenario: ScenarioId): ProtoState {
  const orders = mkOrders(21);
  orders[2].samePinWith = "RW-2004"; orders[3].samePinWith = "RW-2003";
  return { scenario, roundName: "Import 22 Dec 2026 09:10 IST — orders-sample.xlsx", fileName: "orders-sample.xlsx", totalRows: 23, orders, riders: riders(), lastUpdated: NOW, stale: false,
    fixQueue: [flag(orders[12], "f1", "warning", "Contact has 9 digits; check that the number is complete.")],
    plan: { state: "none", snaps: [], perRider: {} } };
}

export function scenario(id: ScenarioId): ProtoState {
  let s = base(id);
  if (id === "attention") {
    s.orders[10].pin = "outside"; s.orders[16].pin = "needs_pin";
    s.riders[1].confirmation = "not_confirmed"; s.riders[2] = { ...s.riders[2], account: "invited", confirmation: "not_confirmed", lastSeenMin: null };
    s.fixQueue = [
      { id: "f2", row: 24, name: "Rejected row 24", severity: "error", imported: false, message: "Location is missing. Row not imported." },
      { id: "f3", row: 25, name: "Rejected row 25", severity: "error", imported: false, message: "Contact looks like Excel scientific notation (9.87E+09); digits are lost. Row not imported." },
      flag(s.orders[10], "f4", "error", "Pin is outside the DU North Campus service area; check it."),
      flag(s.orders[16], "f5", "error", "Location needs a pin: not a Google Maps link."),
      ...s.fixQueue,
    ];
    return s;
  }
  if (id === "ready") return s;
  s = generatePlan(s);
  if (id === "plan_ready") return s;
  s = issuePlan({ ...s, plan: { ...s.plan, snaps: s.plan.snaps.map((x) => ({ ...x, confirmed: true })) } });
  // progress: Asha mostly done, Bilal part way, Chitra has not been heard from for 47 min
  const done = (rid: string, k: number, post = 0) => {
    let c = 0, p = 0;
    s.orders = s.orders.map((o) => (o.riderId !== rid ? o : c < k ? (c++, { ...o, status: "Completed" as Status }) : p < post ? (p++, { ...o, status: "Postponed" as Status }) : o));
  };
  done("r1", 5, 1); done("r2", 3, 1); done("r3", 0);
  s.riders = s.riders.map((r) => (r.id === "r3" ? { ...r, lastSeenMin: 47 } : r));
  if (id === "out_of_date") s.plan = { ...s.plan, state: "out_of_date", note: "RW-2005's pin was edited after the plan was issued." };
  if (id === "offline") { s.stale = true; s.lastUpdated = Date.parse("2026-12-22T14:02:00+05:30"); }
  return s;
}
