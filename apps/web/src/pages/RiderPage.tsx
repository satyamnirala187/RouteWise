import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { api, ApiError, type DeliveryItem, type DeliveryRoundSummary, type DeliveryView as View, type SessionInfo, type Status, type StatusResult } from "../api";
import DeliveryView, { type StatusActions } from "../components/DeliveryView";
import DestinationCard from "../components/DestinationCard";
import RerouteSection from "../components/RerouteSection";
import Shell from "../components/Shell";
import type { Note } from "../components/ui";
import { nextDelivery } from "../next";
import { saveRoute, type SavedRoute } from "../offline/snapshot";
import { inputClass, outlinePill, StatusDot } from "../ui/primitives";
import { useOnline } from "../useOnline";
import { useReroute } from "../useReroute";

/** "09:30", or "Tue 22:10" when it was not today. */
export const clock = (at = new Date()) =>
  at.toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", ...(at.toDateString() === new Date().toDateString() ? {} : { weekday: "short" }) });
const SAID: Record<Status, string> = { Postponed: "Postponed · will return", Completed: "Completed", Pending: "Returned to Pending" };

// The rider's page, one round at a time (the round is in the URL, never in browser storage):
// the next stop first (3A, 3B, 4A), then the full route, recalculation, their setup (2C) and the round picker.
// Since 4D the rider can also recalculate their own route (RerouteSection); while that runs, status and
// setup actions wait, and nothing is ever recalculated automatically.
export default function RiderPage({ session, onSignOut, onUnauthorized }: { session: SessionInfo; onSignOut: () => void; onUnauthorized: () => void }) {
  const [params, setParams] = useSearchParams();
  const [rounds, setRounds] = useState<DeliveryRoundSummary[] | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const current = useRef<string | null>(null);
  const viewAc = useRef<AbortController | null>(null);
  // Status changes (3B): one save at a time; the screen changes only when the server confirms.
  const [saving, setSaving] = useState<StatusActions["saving"]>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ item: DeliveryItem; target: Status; message: string } | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [toast, setToast] = useState<{ shown: string; saved?: string } | null>(null);  // `saved` names the order, for screen readers
  const [loadedAt, setLoadedAt] = useState("");  // when the server last confirmed the view on screen
  const savingRef = useRef(false);
  const rerouteBusy = useRef(false);   // mirrors the reroute flow: a status change is refused while it runs
  const dismissResult = useRef<() => void>(() => undefined);
  const online = useOnline();
  const [postponed, setPostponed] = useState<string | null>(null);  // an order just saved as Postponed: only OFFERS a recalculation

  const fail = useCallback((message: string) => (e: unknown) => {
    if (e instanceof DOMException && e.name === "AbortError") return;
    if (e instanceof ApiError && e.status === 401) return onUnauthorized();
    setError(e instanceof ApiError && e.status === 404 ? "This round is not available to you." : message);
  }, [onUnauthorized]);

  const loadRounds = useCallback((signal?: AbortSignal) =>
    api<DeliveryRoundSummary[]>("/api/rider/delivery-rounds", { signal }).then((r) => { if (!signal?.aborted) setRounds(r); return r; }), []);

  useEffect(() => {
    const ac = new AbortController();
    loadRounds(ac.signal).catch(fail("Could not load your rounds."));
    return () => ac.abort();
  }, [loadRounds, fail]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const requested = params.get("round");
  const roundId = rounds ? (rounds.find((r) => r.round_id === requested)?.round_id ?? rounds[0]?.round_id ?? null) : null;
  current.current = roundId;
  const selected = rounds?.find((r) => r.round_id === roundId) ?? null;

  /** Load the delivery view for one round; a newer load or a round switch aborts it, and a
   * response for a round that is no longer selected is dropped. */
  const fetchView = useCallback((id: string): Promise<View | null> => {
    viewAc.current?.abort();
    const ac = new AbortController();
    viewAc.current = ac;
    setLoading(true);
    return api<View>(`/api/rider/rounds/${id}/deliveries`, { signal: ac.signal })
      .then((v) => {
        if (ac.signal.aborted || current.current !== id) return null;  // replaced by a newer load or another round
        setView(v); setLoadedAt(clock()); setError(null);
        return v;
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === "AbortError") return null;
        throw e;
      })
      .finally(() => { if (viewAc.current === ac) { viewAc.current = null; setLoading(false); } });
  }, []);

  const loadView = useCallback((id: string) => { fetchView(id).catch(fail("Could not load your deliveries.")); }, [fetchView, fail]);

  /** The reroute flow reads the view itself (to confirm a result); its own messages explain a failure. */
  const reloadForReroute = useCallback((id: string) => fetchView(id).catch((e) => {
    if (!(e instanceof ApiError && e.status === 401)) setError("Could not load your deliveries.");
    throw e;
  }), [fetchView]);

  useEffect(() => {
    if (!roundId) return;
    setView(null); setError(null); setNote(null); setToast(null); setFailed(null); setConfirming(null); setPostponed(null);
    loadView(roundId);
    return () => { viewAc.current?.abort(); viewAc.current = null; };
  }, [roundId, loadView]);

  // Every view here comes from the server: whenever it changes, the phone's saved route follows.
  useEffect(() => { if (view) void saveRoute(() => api<Omit<SavedRoute, "saved_at">>("/api/rider/snapshot")); }, [view]);

  const refresh = useCallback(() => {
    if (!roundId) return;
    loadView(roundId);
    loadRounds().catch(fail("Could not load your rounds."));
  }, [roundId, loadView, loadRounds, fail]);

  /** Save one status change. Duplicate taps are ignored while a save is in flight; a retry
   * sends the same expected version, and the server treats a repeat as "already done". */
  const change = useCallback(async (item: DeliveryItem, target: Status) => {
    if (savingRef.current || rerouteBusy.current || !roundId) return;
    const id = roundId;
    savingRef.current = true;
    setSaving({ id: item.id, target }); setNote(null); setToast(null); setFailed(null);
    let returned: StatusResult | null = null;
    try {
      // The server lets a rider complete only a Pending order, so a return stop goes back to Pending first. A retry repeats both safely.
      if (item.status === "Postponed" && target === "Completed") {
        returned = await api<StatusResult>(`/api/rider/orders/${item.id}/status`, { method: "POST", json: { status: "Pending", expected_version: item.version } });
      }
      const res = await api<StatusResult>(`/api/rider/orders/${item.id}/status`, {
        method: "POST", json: { status: target, expected_version: (returned?.order ?? item).version },
      });
      if (current.current !== id || res.view.round_id !== id) return;  // the rider moved to another round
      viewAc.current?.abort();  // an older load must not replace this newer, server-confirmed view
      setView(res.view); setLoadedAt(clock()); setConfirming(null);
      setToast(res.changed ? { saved: `${item.order_code} saved as ${target}.`, shown: SAID[target] } : { shown: `${item.order_code} was already ${target}; nothing changed.` });
      // A confirmed Postpone only OFFERS a recalculation (the rider may keep the saved order); any other change retires the offer.
      setPostponed(res.changed && target === "Postponed" ? item.order_code : null);
      dismissResult.current();  // an earlier recalculation message is about the route as it was before this change
      loadRounds().catch(() => undefined);  // picker counts; the list itself is already current
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onUnauthorized();
      if (current.current !== id) return;
      setConfirming(null);
      if (e instanceof ApiError && e.status < 500) {
        // Refused (changed elsewhere, reassigned, not allowed, gone): nothing was overwritten.
        setNote({ kind: e.status === 409 ? "warn" : "error", text: e.message });
        loadView(id);
      } else {
        // No answer is not proof of failure: the server may have saved it. Retry is safe (a repeat is "already done").
        if (returned) { viewAc.current?.abort(); setView(returned.view); setLoadedAt(clock()); }
        setFailed({ item: returned?.order ?? item, target, message: "Could not confirm the save; showing the last confirmed status." });
      }
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }, [roundId, loadView, loadRounds, onUnauthorized]);

  // 4D: the rider's own recalculation. While it runs (or locates, or checks), status and setup actions wait.
  const rr = useReroute({ roundId, view, reload: reloadForReroute, onUnauthorized, online, statusBusy: saving !== null });
  rerouteBusy.current = rr.busy;
  useEffect(() => { if (rr.phase !== "idle") setPostponed(null); }, [rr.phase]);
  dismissResult.current = rr.retire;   // a confirmed status change retires an old message, never one still unresolved

  const actions: StatusActions = {
    saving, blocked: rr.busy, confirming, failed: failed && { id: failed.item.id, target: failed.target, message: failed.message },
    change: (item, target) => { void change(item, target); },
    confirm: (oid) => { setConfirming(oid); setFailed(null); },
    retry: () => { if (failed) void change(failed.item, failed.target); },
  };

  const select = (id: string) => setParams((p) => { const next = new URLSearchParams(p); next.set("round", id); return next; });
  const needConfirm = rounds?.filter((r) => r.participating && r.confirmation !== "confirmed" && r.round_id !== roundId) ?? [];

  /** "Done" on a finished round: open another round that still has something to do, if there is one. */
  const finish = () => {
    loadRounds().then((all) => {
      const open = all.find((r) => r.round_id !== roundId && (r.orders.pending + r.orders.postponed > 0 || (r.participating && r.confirmation !== "confirmed")));
      if (open) select(open.round_id); else setToast({ shown: "No other deliveries" });
    }).catch(fail("Could not load your rounds."));
  };

  const shown = view && view.round_id === roundId ? view : null;
  const complete = !!shown && nextDelivery(shown).kind === "done";
  const frame = (children: ReactNode) => (
    <Shell session={session} onSignOut={onSignOut}
      status={!online ? <StatusDot tone="amber" className="text-left">Offline{shown && ` · route from ${loadedAt}`}</StatusDot> : !complete && <StatusDot tone="green">Online</StatusDot>}>
      {children}
    </Shell>
  );
  const problem = error && <p role="alert" className="mt-4"><StatusDot tone="red">{error}</StatusDot></p>;

  if (rounds === null) return frame(problem || <p role="status" className="mt-8 text-rw-muted">Loading…</p>);
  if (rounds.length === 0) {
    return frame(<h1 className="mt-8 text-[34px] font-extrabold leading-[1.05] tracking-[-0.035em]" data-testid="no-rounds">You are not part of any round yet</h1>);
  }

  const setup = selected?.participating && (
    <section id="my-setup" aria-labelledby="my-setup-title">
      <h2 id="my-setup-title" className="mb-2 text-xl font-extrabold tracking-[-0.03em]">My setup</h2>
      <ul>
        <DestinationCard key={selected.round_id} roundId={selected.round_id} roundName={selected.round_name}
          onUnauthorized={onUnauthorized} onChanged={refresh} disabled={rr.busy} />
      </ul>
    </section>
  );
  const link = "flex min-h-11 items-center underline underline-offset-4";
  // What needs the rider, one line each, above the stop. Everything here is server state; the details are further down the page.
  const notices = (
    <div className="mt-3 empty:hidden">
      {problem}
      {note && <p role={note.kind === "error" ? "alert" : "status"} className="py-2"><StatusDot tone={note.kind === "error" ? "red" : "amber"}>{note.text}</StatusDot></p>}
      {rr.busy && <a href="#reroute" className={link}><StatusDot tone="blue">Recalculating your route…</StatusDot></a>}
      {shown?.setup && shown.setup.confirmation !== "confirmed" && nextDelivery(shown).kind !== "none" && <a href="#my-setup" className={link}><StatusDot tone="amber">Confirm your setup</StatusDot></a>}
      {shown?.plan?.rider_route?.awaiting_recalculation && shown.setup?.confirmation === "confirmed" && (
        <a href="#reroute" className={link}><StatusDot tone="amber">Recalculate for your new destination</StatusDot></a>
      )}
      {needConfirm.length > 0 && (
        <button type="button" className={`${link} text-left`} data-testid="other-rounds-to-confirm" onClick={() => select(needConfirm[0].round_id)}>
          <StatusDot tone="amber">{needConfirm.length} other {needConfirm.length === 1 ? "round" : "rounds"} to confirm</StatusDot>
        </button>
      )}
    </div>
  );

  return frame(
    <>
      <p role="status" aria-live="polite" data-testid="toast" className="pointer-events-none fixed inset-x-0 top-24 z-30 flex justify-center px-5">
        {toast && (
          <span className="rounded-full bg-rw-ink px-6 py-3 text-[17px] font-extrabold text-rw-paper">
            {toast.saved && <span className="sr-only">{toast.saved}</span>}<span aria-hidden={!!toast.saved}>{toast.shown}</span>
          </span>
        )}
      </p>
      {shown ? (
        <DeliveryView view={shown} actions={actions} notices={notices} onDone={finish}
          rerouteSlot={<>
            {shown.participating && <RerouteSection view={shown} rr={rr} online={online} statusBusy={saving !== null} postponed={postponed} onKeep={() => setPostponed(null)} />}
            {setup}
          </>} />
      ) : (
        <>{notices}{error ? <div className="mt-6">{setup}</div> : <p role="status" className="mt-8 text-rw-muted">Loading deliveries…</p>}</>
      )}
      <div className="mt-6 flex items-end gap-2">
        <label className="min-w-0 flex-1 font-bold">Round
          <select className={`${inputClass} mt-1`} value={roundId ?? ""} onChange={(e) => select(e.target.value)}>
            {rounds.map((r) => (
              <option key={r.round_id} value={r.round_id}>
                {r.round_name} — {r.participating && r.confirmation !== "confirmed" ? "confirm your setup" : `${r.orders.pending} to deliver`}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={outlinePill} onClick={refresh} disabled={loading}>Refresh</button>
      </div>
    </>,
  );
}
