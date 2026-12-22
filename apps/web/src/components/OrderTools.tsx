import { useEffect, useRef, useState } from "react";
import { api, ApiError, isDefiniteRefusal, type AdminOrder, type RoundRider, type StopGroupOrderRef, type StopGroupOverview } from "../api";
import { inputClass, Message, primaryButton, secondaryButton, type Note } from "./ui";

/** Owner (assigned rider from the current plan) and owner lock are different things and are
 * always shown separately. */
export function PlanningBadges({ order, names }: { order: AdminOrder; names: Record<string, string> }) {
  const p = order.planning;
  return (
    <>
      {p.assigned_rider_id && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800" data-testid="assigned-badge">
          Assigned: {names[p.assigned_rider_id] ?? "rider not in round"}
        </span>
      )}
      {p.locked_rider_id && (
        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-900" data-testid="lock-badge">
          🔒 Locked to {names[p.locked_rider_id] ?? "rider not in round"}
        </span>
      )}
      {p.first_priority && (
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-900" data-testid="priority-badge">First delivery</span>
      )}
      {order.stop_group && (
        <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-900" data-testid="group-badge">
          🏢 One stop with {order.stop_group.members.filter((c) => c !== order.order_code).join(", ")}
        </span>
      )}
      {!order.stop_group && order.same_pin_as.length > 0 && (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-950" data-testid="same-pin-badge">
          Same pin as {order.same_pin_as.join(", ")}
        </span>
      )}
    </>
  );
}

/** What a refresh did to the data on screen (see `refresh`). */
export type Refreshed = "applied" | "failed" | "obsolete";

/** Manual assignment for many orders at once (all succeed or none do, with version checks). */
export function BulkAssign({ roundId, orders, riders, names, onDone, onUnauthorized }: {
  roundId: string; orders: AdminOrder[]; riders: RoundRider[]; names: Record<string, string>; onDone: () => void; onUnauthorized: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [riderId, setRiderId] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = orders.filter((o) => o.status === "Pending");
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function apply() {
    const chosen = orders.filter((o) => selected.has(o.id));
    if (chosen.length === 0) return setNote({ kind: "error", text: "Select at least one order." });
    setBusy(true); setNote(null); setConflict(false);
    try {
      const r = await api<{ changed: number }>(`/api/admin/rounds/${roundId}/locks`, {
        method: "POST", json: { rider_id: riderId || null, orders: chosen.map((o) => ({ id: o.id, version: o.version })) },
      });
      setNote({ kind: "ok", text: riderId ? `${r.changed} order(s) locked to ${names[riderId]}.` : `${r.changed} lock(s) cleared.` });
      setSelected(new Set());
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onUnauthorized();
      setConflict(e instanceof ApiError && e.status === 409);
      setNote({ kind: "error", text: e instanceof ApiError ? `${e.message} Nothing was changed.` : "Assignment failed.", details: e instanceof ApiError ? e.details : [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-4 rounded-[18px] border-2 border-rw-line bg-rw-card p-4" data-testid="bulk-assign">
      <summary className="min-h-11 cursor-pointer content-center text-lg font-extrabold tracking-[-0.02em]">Bulk assign</summary>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={secondaryButton} onClick={() => setSelected(new Set(pending.filter((o) => !o.planning.locked_rider_id).map((o) => o.id)))}>
          Select unlocked Pending
        </button>
        <button type="button" className={secondaryButton} onClick={() => setSelected(new Set())}>Clear selection</button>
      </div>
      <ul className="mt-3 grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2" aria-label="Orders to assign">
        {pending.map((o) => (
          <li key={o.id}>
            <label className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm hover:bg-slate-50">
              <input type="checkbox" className="size-5" checked={selected.has(o.id)} onChange={() => toggle(o.id)} />
              <span className="font-mono text-xs text-slate-500">{o.order_code}</span>
              <span className="min-w-0 truncate">{o.customer_name}</span>
              {o.planning.locked_rider_id && <span className="text-xs text-indigo-800">🔒 {names[o.planning.locked_rider_id]}</span>}
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-48 flex-1 text-sm font-medium">Lock selected orders to
          <select className={inputClass} value={riderId} onChange={(e) => setRiderId(e.target.value)}>
            <option value="">No one (clear their locks)</option>
            {riders.map((r) => <option key={r.rider_id} value={r.rider_id}>{r.display_name}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy} className={primaryButton} onClick={apply}>Apply to {selected.size} order(s)</button>
      </div>
      <div className="mt-3"><Message note={note} onReload={conflict ? () => { setNote(null); onDone(); } : undefined} /></div>
    </details>
  );
}

/** Same-building stops (step 4C). Orders with EXACTLY the same pin are suggested; nothing is grouped until
 * the admin confirms. Nearby pins are never suggested, and identical pins may stay separate stops (different
 * entrances). Grouping changes no status, customer detail or owner. */
const UNCERTAIN_CHANGE = "Could not confirm the change. Reload to check the current groups.";

export function StopGroups({ roundId, overview, onDone, onUnauthorized }: {
  roundId: string; overview: StopGroupOverview; onDone: () => Promise<Refreshed>; onUnauthorized: () => void;
}) {
  const [note, setNote] = useState<Note>(null);
  const [reload, setReload] = useState<"conflict" | "uncertain" | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const alive = useRef(true);  // this panel belongs to one round; once another is selected it is gone
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /** Send one change. "Nothing was changed" is said only when the API itself rejected the request. A network
   * failure, an unreadable answer or a server error leaves the outcome unknown (the server may have committed
   * the change), so it is reported as such, with a reload of the current server data. A mutation is never retried here. */
  async function run(action: () => Promise<string>) {
    setBusy(true); setNote(null); setReload(null);
    try {
      setNote({ kind: "ok", text: await action() });
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onUnauthorized();
      if (isDefiniteRefusal(e)) {
        const refusal = e as ApiError;
        setReload(refusal.status === 409 ? "conflict" : null);
        setNote({ kind: "error", text: `${refusal.message} Nothing was changed.`, details: refusal.details });
      } else {
        setReload("uncertain");
        setNote({ kind: "warn", text: UNCERTAIN_CHANGE });
      }
    } finally {
      setBusy(false);
    }
  }

  /** Fetch the current server data (a read, never a repeat of the change). While it loads, a loading state shows.
   * Only a successful load of this round confirms the reload: after an uncertain outcome the loaded lists are
   * the answer, and the message says so. If the load fails the earlier warning and the reload button stay, so
   * it can be read again; the change itself is never sent again. */
  async function reloadFromServer() {
    setReloading(true);
    const outcome = await onDone();
    if (!alive.current) return;  // another round was selected meanwhile: nothing here applies any more
    setReloading(false);
    if (outcome !== "applied") return;
    setNote(reload === "uncertain" ? { kind: "ok", text: "Reloaded: these are the groups the server has now." } : null);
    setReload(null);
  }

  /** The whole stop: the suggested orders plus every member of any group they already belong to. */
  function groupAsOneStop(suggested: (StopGroupOrderRef & { stop_group: string | null })[]) {
    const all = new Map<string, StopGroupOrderRef>();
    for (const o of suggested) {
      all.set(o.id, o);
      for (const m of overview.groups.find((g) => g.id === o.stop_group)?.orders ?? []) all.set(m.id, m);
    }
    return run(async () => {
      const r = await api<{ group: { orders: string[] } }>(`/api/admin/rounds/${roundId}/stop-groups`, {
        method: "POST", json: { orders: [...all.values()].map((o) => ({ id: o.id, version: o.version })) },
      });
      return `${r.group.orders.join(", ")} now share one stop. Statuses, customers and riders are unchanged; re-optimize to plan with it.`;
    });
  }

  const ungroup = (o: StopGroupOrderRef) => run(async () => {
    const r = await api<{ notice: string }>(`/api/admin/orders/${o.id}/stop-group`, { method: "DELETE", json: { version: o.version } });
    return `${r.notice} Re-optimize to plan without it.`;
  });

  const count = overview.suggestions.length + overview.groups.length;
  return (
    <details className="mt-4 rounded-[18px] border-2 border-rw-line bg-rw-card p-4" data-testid="stop-groups">
      <summary className="min-h-11 cursor-pointer content-center text-lg font-extrabold tracking-[-0.02em]">
        Same-building stops{count > 0 ? ` (${overview.groups.length} grouped, ${overview.suggestions.length} suggested)` : ""}
      </summary>
      {count === 0 && <p className="text-sm text-slate-600" data-testid="no-stop-groups">No orders share an identical pin.</p>}

      {overview.suggestions.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Suggested stops">
          {overview.suggestions.map((s) => (
            <li key={s.orders.map((o) => o.id).join()} className="rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-200" data-testid="group-suggestion">
              <p className="font-medium">Same pin: {s.orders.map((o) => `${o.order_code} (${o.status})`).join(", ")}</p>
              <button type="button" disabled={busy || reloading} className={`${primaryButton} mt-2`} onClick={() => groupAsOneStop(s.orders)}>
                Group as one stop
              </button>
            </li>
          ))}
        </ul>
      )}

      {overview.groups.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Stop groups">
          {overview.groups.map((g) => (
            <li key={g.id} className="rounded-lg bg-teal-50 p-3 text-sm ring-1 ring-teal-200" data-testid="stop-group">
              <p className="font-medium">One stop: {g.orders.map((o) => o.order_code).join(", ")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {g.orders.map((o) => (
                  <button key={o.id} type="button" disabled={busy || reloading} className={secondaryButton} onClick={() => ungroup(o)}
                    aria-label={`Ungroup ${o.order_code}`}>
                    Ungroup {o.order_code}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3">
        {reloading
          ? <p role="status" data-testid="groups-reloading" className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">Reloading the current groups…</p>
          : <Message note={note} reloadLabel={reload === "uncertain" ? "Reload the current groups" : undefined}
              onReload={reload ? () => reloadFromServer() : undefined} />}
      </div>
    </details>
  );
}
