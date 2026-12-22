// PROTOTYPE ONLY. Synthetic state and the pure rules behind the handover UI (Prepare, Live, History, Rider). Nothing here calls an API.
// Distances and times are made-up numbers; there is no real routing in the prototype.

export type RiderName = "Asha" | "Rohan";
export type Status = "Pending" | "Completed" | "Postponed";
export type Plan = "none" | "ready" | "issued";
export type Order = { id: string; name: string; area: string; product: string; phone: string; pin: "ok" | "fix"; rider: RiderName | null; seq: number; status: Status; doneAt: string | null };
export type State = { orders: Order[]; plan: Plan; stale: boolean; staleAt: string };
export type Ctx = { s: State; update: (f: (s: State) => State) => void };

export const RIDERS = [{ name: "Asha", where: "Home" }, { name: "Rohan", where: "Office" }] as const;
export const ROUTE_STATS: Record<RiderName, string> = { Asha: "4.2 km · 38 min", Rohan: "5.1 km · 44 min" };

/** The sample import file. Customers share their location, so every row is normally Ready; Rahul is the one rare Fix pin example. */
export const FILE = {
  name: "customers-today.xlsx",
  rows: [
    { name: "Ananya Sharma", area: "Kamla Nagar", product: "Notebook set", phone: "9810000001", pin: "ok" },
    { name: "Rahul Verma", area: "GTB Nagar", product: "Water bottle", phone: "9810000002", pin: "fix" },
    { name: "Priya Singh", area: "Hudson Lane", product: "Desk lamp", phone: "9810000003", pin: "ok" },
    { name: "Kabir Malhotra", area: "Model Town", product: "Backpack", phone: "9810000004", pin: "ok" },
    { name: "Sana Khan", area: "Vijay Nagar", product: "Headphones", phone: "9810000005", pin: "ok" },
    { name: "Arjun Mehta", area: "Kingsway Camp", product: "Shoes", phone: "9810000006", pin: "ok" },
  ],
} as const;

export const empty = (): State => ({ orders: [], plan: "none", stale: false, staleAt: "12:14" });
export const importOrders = (s: State): State => ({
  ...s, plan: "none",
  orders: FILE.rows.map((r, i) => ({ ...r, id: `o${i + 1}`, rider: null, seq: 0, status: "Pending" as Status, doneAt: null })),
});

export const fixCount = (s: State) => s.orders.filter((o) => o.pin === "fix").length;
export const savePin = (s: State, id: string): State => ({ ...s, orders: s.orders.map((o) => (o.id === id ? { ...o, pin: "ok" } : o)) });

/** Asha takes the first half in file order, Rohan the rest; stop numbers restart for each rider. */
export function makePlan(s: State): State {
  if (s.plan !== "none" || s.orders.length === 0 || fixCount(s) > 0) return s;
  const half = Math.ceil(s.orders.length / 2);
  return { ...s, plan: "ready", orders: s.orders.map((o, i) => ({ ...o, rider: i < half ? "Asha" : "Rohan", seq: i < half ? i + 1 : i - half + 1 })) };
}
export const issuePlan = (s: State): State => (s.plan === "ready" ? { ...s, plan: "issued" } : s);

export type Primary = { kind: "import" | "fix" | "make" | "issue" | "live"; label: string };
/** The one header action for Prepare, in the order the work has to happen. */
export function primary(s: State): Primary {
  const n = fixCount(s);
  if (s.orders.length === 0) return { kind: "import", label: "Import orders" };
  if (n > 0) return { kind: "fix", label: `Fix ${n} order${n > 1 ? "s" : ""}` };
  if (s.plan === "none") return { kind: "make", label: "Make plan" };
  if (s.plan === "ready") return { kind: "issue", label: "Issue routes" };
  return { kind: "live", label: "Open Live" };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
export function subtitle(s: State): string {
  if (s.orders.length === 0) return `No orders yet · ${plural(RIDERS.length, "rider")}`;
  const plan = s.plan === "none" ? "Plan not made" : s.plan === "ready" ? "Plan ready" : "Plan issued";
  return `${plural(s.orders.length, "order")} · ${plural(RIDERS.length, "rider")} · ${plan}`;
}
export function flowCards(s: State): { orders: string; riders: string; plan: string } {
  const n = fixCount(s);
  return {
    orders: s.orders.length === 0 ? "0 orders" : n > 0 ? `${n} needs fixing` : `${s.orders.length} ready`,
    riders: s.orders.length === 0 ? plural(RIDERS.length, "rider") : `${RIDERS.length} ready`,
    plan: s.plan === "none" ? "Waiting" : s.plan === "ready" ? "Ready to issue" : "Issued",
  };
}

export const routeOf = (s: State, rider: RiderName) => s.orders.filter((o) => o.rider === rider).sort((a, b) => a.seq - b.seq);
/** The next stop is the first Pending one in route order; Postponed stops come back only after every Pending stop is done. */
export function nextStop(stops: Order[]): { order: Order; returning: boolean } | null {
  const pending = stops.find((o) => o.status === "Pending");
  if (pending) return { order: pending, returning: false };
  const back = stops.find((o) => o.status === "Postponed");
  return back ? { order: back, returning: true } : null;
}
export const doneCount = (stops: Order[]) => stops.filter((o) => o.status === "Completed").length;
export const setStatus = (s: State, id: string, status: Status, at: string): State => ({
  ...s, orders: s.orders.map((o) => (o.id === id ? { ...o, status, doneAt: status === "Completed" ? at : null } : o)),
});
/** "98XXX XXXXX": the rider sees the number masked; the Call button still dials the full one. */
export const maskPhone = (p: string) => (p.length >= 5 ? `${p.slice(0, 2)}XXX ${"X".repeat(Math.max(p.length - 5, 0))}` : "XXXXX");

export type Tone = "green" | "amber" | "blue" | "red";
export type Live = {
  total: number; completed: number; pending: number; attention: number;
  riders: { name: RiderName; done: number; total: number; label: string; tone: Tone }[];
  lines: { tone: Tone; text: string }[]; detail: string | null;
};
/** Exceptions (postponed stops) come first; riders still out are listed only when nothing is wrong. */
export function liveSummary(s: State): Live {
  const completed = s.orders.filter((o) => o.status === "Completed").length, total = s.orders.length;
  const riders = RIDERS.map((r) => {
    const stops = routeOf(s, r.name), done = doneCount(stops);
    const complete = stops.length > 0 && done === stops.length;
    return { name: r.name, done, total: stops.length, label: complete ? "Route complete" : done === 0 ? "Waiting" : "Delivering", tone: (complete ? "green" : "blue") as Tone };
  });
  const lines: Live["lines"] = s.orders.filter((o) => o.status === "Postponed").map((o) => ({ tone: "amber" as Tone, text: `${o.name} postponed` }));
  const complete = total > 0 && completed === total;
  if (lines.length === 0 && !complete) for (const r of riders) if (r.total > 0 && r.done < r.total) lines.push({ tone: "blue", text: `${r.name} ${r.done === 0 ? "waiting" : "delivering"}` });
  if (complete) lines.push({ tone: "green", text: "Nothing stuck" });
  return { total, completed, pending: total - completed, attention: s.orders.filter((o) => o.status === "Postponed").length, riders, lines, detail: complete ? "All deliveries completed." : null };
}

export type ScenarioId = "start" | "fix" | "ready" | "plan" | "issued" | "progress" | "complete" | "stale";
export const SCENARIOS: { id: ScenarioId; label: string; page: "prepare" | "live" }[] = [
  { id: "start", label: "Prepare: empty", page: "prepare" }, { id: "fix", label: "Prepare: one Fix pin", page: "prepare" },
  { id: "ready", label: "Prepare: all ready", page: "prepare" }, { id: "plan", label: "Plan ready", page: "prepare" },
  { id: "issued", label: "Plan issued", page: "prepare" }, { id: "progress", label: "Live: in progress", page: "live" },
  { id: "complete", label: "Live: complete", page: "live" }, { id: "stale", label: "Live: offline", page: "live" },
];
export function scenario(id: ScenarioId): State {
  let s = empty();
  if (id === "start") return s;
  s = importOrders(s);
  if (id === "fix") return s;
  s = savePin(s, "o2");
  if (id === "ready") return s;
  s = makePlan(s);
  if (id === "plan") return s;
  s = issuePlan(s);
  if (id === "issued") return s;
  const ids = ["o1", "o2", "o3", "o4", "o5", "o6"].slice(0, id === "complete" ? 6 : 4);   // Asha's three, then Rohan's first
  ids.forEach((oid, i) => { s = setStatus(s, oid, "Completed", `18:${String(12 + i * 8).padStart(2, "0")}`); });
  return id === "stale" ? { ...s, stale: true } : s;
}

// History: the last 15 rounds only. The dataset holds 17 so the limit is visible; older rounds are never deleted, only not listed.
export type Round = { id: string; name: string; date: string; orders: number; completed: number; rows: { time: string; name: string; rider: RiderName }[] };
export const HISTORY_LIMIT = 15;
const NAMES = FILE.rows.map((r) => r.name);
function round(i: number, name: string, date: string, orders: number, completed: number): Round {
  const evening = name.includes("Evening");
  return { id: `r${i}`, name, date, orders, completed, rows: Array.from({ length: completed }, (_, k) => {
    const m = k * 7 + 12;
    return { time: `${String((evening ? 17 : 9) + Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, name: NAMES[(k + i) % NAMES.length], rider: (k % 2 === 0 ? "Asha" : "Rohan") as RiderName };
  }) };
}
export const ROUNDS: Round[] = [
  round(0, "Today · Evening", "22 Dec 2026", 6, 6), round(1, "Today · Morning", "22 Dec 2026", 18, 18),
  round(2, "Yesterday · Evening", "21 Dec 2026", 21, 19), round(3, "Yesterday · Morning", "21 Dec 2026", 16, 16),
  ...Array.from({ length: 13 }, (_, k) => round(k + 4, `${20 - Math.floor(k / 2)} Dec · ${k % 2 === 0 ? "Evening" : "Morning"}`, `${20 - Math.floor(k / 2)} Dec 2026`, 12 + k, 12 + k)),
];
ROUNDS[0].rows = FILE.rows.map((r, i) => ({ time: ["18:12", "18:24", "18:31", "18:40", "18:52", "19:05"][i], name: r.name, rider: (i % 2 === 0 ? "Asha" : "Rohan") as RiderName }));
export const listedRounds = () => ROUNDS.slice(0, HISTORY_LIMIT);

/** Search matches a customer, a rider or a date. A round whose name or date matches keeps all its rows; null means no match. */
export function searchRound(r: Round, q: string): Round["rows"] | null {
  const k = q.trim().toLowerCase();
  if (!k) return r.rows;
  if (`${r.name} ${r.date}`.toLowerCase().includes(k)) return r.rows;
  const hit = r.rows.filter((d) => `${d.name} ${d.rider}`.toLowerCase().includes(k));
  return hit.length ? hit : null;
}
