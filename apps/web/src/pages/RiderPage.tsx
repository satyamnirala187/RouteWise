import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { api, ApiError, SESSION_CHECK_TIMEOUT_MS, type DeliveryItem, type DeliveryRoundSummary, type DeliveryView as View, type SessionInfo, type Status, type StatusResult } from "../api";
import DeliveryView, { type StatusActions } from "../components/DeliveryView";
import DestinationCard from "../components/DestinationCard";
import RerouteSection from "../components/RerouteSection";
import { Availability, Offers, Pickup } from "../components/RiderDuty";
import { NotSaved, queuedText, RoundSelect, Toast, waitingToast, type ToastText } from "../components/Queue";
import Shell from "../components/Shell";
import type { Note } from "../components/ui";
import { whenIdle } from "../idle";
import { nextDelivery } from "../next";
import { enqueue, sync, update, useQueue, withQueue, type Change } from "../offline/queue";
import { saveRoute, type SavedRoute } from "../offline/snapshot";
import { useProof, type Photo } from "../photo";
import { StatusDot } from "../ui/primitives";
import { useOnline } from "../useOnline";
import { useReroute } from "../useReroute";
import { REFRESH_MS } from "./LivePage";

/** Something is left to deliver, to confirm, or to wait for (a round that is not planned and issued yet). */
const unfinished = (r: DeliveryRoundSummary) => r.orders.pending + r.orders.postponed > 0
  || (r.participating && !r.offer && r.orders.completed === 0 && (r.confirmation !== "confirmed" || !r.has_plan));

/** "09:30", or "Tue 22:10" when it was not today. */
export const clock = (at = new Date()) =>
  at.toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", ...(at.toDateString() === new Date().toDateString() ? {} : { weekday: "short" }) });
// shortcut: a photo that needs more than 30 s stays queued until the connection is better, send it in parts if that happens on the road.
const PHOTO_TIMEOUT_MS = 30_000;
const send = (c: Change) => api<StatusResult>(`/api/rider/orders/${c.order_id}/status`,
  { method: "POST", json: { status: c.status, expected_version: c.version, op_id: c.op_id, photo: c.photo }, signal: AbortSignal.timeout(c.photo ? PHOTO_TIMEOUT_MS : SESSION_CHECK_TIMEOUT_MS) });
export const RETRY_MS = 15_000;   // while something waits and the page is open
const SAID: Record<Status, string> = { Postponed: "Postponed · will return", Completed: "Completed", Pending: "Returned to Pending" };

// The rider's page, one round at a time (the round is in the URL, never in browser storage):
// the next stop first (3A, 3B, 4A), then the full route, recalculation, their setup (2C) and the round picker.
// Since 4D the rider can also recalculate their own route (RerouteSection); while that runs, status and
// setup actions wait, and nothing is ever recalculated automatically. There is no Refresh button: the page reads the server by itself.
export default function RiderPage({ session, onSignOut, onUnauthorized }: { session: SessionInfo; onSignOut: () => void; onUnauthorized: () => void }) {
  const [params, setParams] = useSearchParams();
  const [all, setRounds] = useState<DeliveryRoundSummary[] | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<string | null>(null);
  const viewAc = useRef<AbortController | null>(null);
  // Status changes (3B): one tap at a time. Each is written to the phone first, then sent (2B); without an answer it stays queued.
  const [saving, setSaving] = useState<StatusActions["saving"]>(null);
  const { proof, take, cancel } = useProof();
  const [taking, setTaking] = useState(session.online === true);   // the rider's own switch, not the connection
  const { unsent, refused, count, show } = useQueue(session.username);
  const [syncing, setSyncing] = useState(false);
  const [down, setDown] = useState(false);   // the last change we sent got no answer, whatever the browser says about the network
  const [note, setNote] = useState<Note>(null);
  const [toast, setToast] = useState<ToastText>(null);
  const [loadedAt, setLoadedAt] = useState("");  // when the server last confirmed the view on screen
  const savingRef = useRef(false);
  const roundsTurn = useRef(0), flushTurn = useRef(0);   // the newest request wins, also over an older one that waited for a quiet moment
  const looking = useRef(false);
  const learnt = useRef<{ view: View | null; reload: boolean }>({ view: null, reload: false });   // what syncs have learnt and the screen does not show yet
  const rerouteBusy = useRef(false);   // mirrors the reroute flow: a status change is refused while it runs
  const dismissResult = useRef<() => void>(() => undefined);
  const online = useOnline();

  const fail = useCallback((message: string) => (e: unknown) => {
    if (e instanceof DOMException && e.name === "AbortError") return;
    if (e instanceof ApiError && e.status === 401) return onUnauthorized();
    setError(e instanceof ApiError && e.status === 404 ? "This round is not available to you." : message);
  }, [onUnauthorized]);

  /** `held` (here and below): nobody asked for it, so it reaches the screen only when the rider is not touching it. */
  const loadRounds = useCallback((signal?: AbortSignal, held = false) => {
    const turn = ++roundsTurn.current;
    return api<DeliveryRoundSummary[]>("/api/rider/delivery-rounds", { signal }).then(async (r) => {
      if (held) await whenIdle();
      if (!signal?.aborted && turn === roundsTurn.current) setRounds(r);
      return r;
    });
  }, []);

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

  // A round that is only offered is no round of theirs yet. One in which they already hold orders (they left it and are asked back) stays open.
  const rounds = all && all.filter((r) => !r.offer || r.orders.pending + r.orders.postponed + r.orders.completed > 0);
  const requested = params.get("round");
  // The round asked for in the address (if it has something to show), else the one already open, else the oldest unfinished one.
  const roundId = !rounds ? null : (rounds.find((r) => r.round_id === requested && (unfinished(r) || r.orders.completed > 0))
    ?? rounds.find((r) => r.round_id === current.current) ?? rounds.findLast(unfinished) ?? rounds[0])?.round_id ?? null;
  current.current = roundId;
  const selected = rounds?.find((r) => r.round_id === roundId) ?? null;

  /** Load the delivery view for one round; a newer load or a round switch aborts it, and a
   * response for a round that is no longer selected is dropped. */
  const fetchView = useCallback((id: string, held = false): Promise<View | null> => {
    viewAc.current?.abort();
    const ac = new AbortController();
    viewAc.current = ac;
    return api<View>(`/api/rider/rounds/${id}/deliveries`, { signal: ac.signal })
      .then(async (v) => {
        if (held) await whenIdle();
        if (ac.signal.aborted || current.current !== id) return null;  // replaced by a newer load or another round
        setView(v); setLoadedAt(clock()); setError(null); setDown(false);
        return v;
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === "AbortError") return null;
        throw e;
      })
      .finally(() => { if (viewAc.current === ac) viewAc.current = null; });
  }, []);

  const loadView = useCallback((id: string) => { fetchView(id).catch(fail("Could not load your deliveries.")); }, [fetchView, fail]);

  /** The reroute flow reads the view itself (to confirm a result); its own messages explain a failure. */
  const reloadForReroute = useCallback((id: string) => fetchView(id).catch((e) => {
    if (!(e instanceof ApiError && e.status === 401)) setError("Could not load your deliveries.");
    throw e;
  }), [fetchView]);

  useEffect(() => {
    if (!roundId) return;
    setView(null); setError(null); setNote(null); setToast(null); cancel();
    loadView(roundId);
    return () => { viewAc.current?.abort(); viewAc.current = null; };
  }, [roundId, loadView, cancel]);

  // Every view here comes from the server: whenever it changes, the phone's saved route follows.
  useEffect(() => { if (view) void saveRoute(() => api<Omit<SavedRoute, "saved_at">>("/api/rider/snapshot")); }, [view]);

  const refresh = useCallback(() => {
    if (roundId) loadView(roundId);
    loadRounds().catch(fail("Could not load your rounds."));
  }, [roundId, loadView, loadRounds, fail]);

  const offline = !online || down;
  /** Send what waits on the phone and show the server's state. Safe to repeat: the server applies each change once. */
  const flush = useCallback(async (held = false): Promise<Change[]> => {
    const turn = ++flushTurn.current;
    setSyncing(true);
    const { queue, saved, refused: no, error: e } = await sync(session.username, send);
    setSyncing(false);
    if (e instanceof ApiError && e.status === 401) { onUnauthorized(); return queue; }   // the queue stays for the same rider's next log-in
    if (saved.length + no > 0) {
      const view = saved.at(-1)?.result.view ?? null;
      learnt.current = { view, reload: no > 0 || view === null };
    }
    if (held) await whenIdle();
    if (held && turn !== flushTurn.current) return queue;   // a newer one shows it, together with its own
    setDown(e !== null && !(e instanceof ApiError));
    const id = current.current;
    const { view: answer, reload } = learnt.current;
    if (answer && !reload && answer.round_id === id) {
      viewAc.current?.abort();  // an older load must not replace this newer, server-confirmed view
      setView(answer); setLoadedAt(clock());
    } else if (id && (answer || reload)) {
      try { await fetchView(id); } catch { return queue; }   // the changes stay marked until the server's state can be read
    }
    if (answer || reload) loadRounds(undefined, true).catch(() => undefined);  // picker counts; the list itself is already current
    learnt.current = { view: null, reload: false };
    show(queue);
    return queue;
  }, [session.username, onUnauthorized, fetchView, loadRounds, show]);

  // Read the server again when the page comes back to the front and every 30 seconds while it is open, so a route the admin has just issued appears by itself.
  useEffect(() => {
    const look = async () => {
      if (looking.current || document.hidden || savingRef.current || rerouteBusy.current) return;
      looking.current = true;
      try {
        await loadRounds(undefined, true);
        if (current.current) await fetchView(current.current, true);
        show(await update());
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return onUnauthorized();
        await whenIdle();
        if (!(e instanceof ApiError)) setDown(true);
      } finally { looking.current = false; }
    };
    document.addEventListener("visibilitychange", look);
    const timer = setInterval(look, REFRESH_MS);
    return () => { document.removeEventListener("visibilitychange", look); clearInterval(timer); };
  }, [loadRounds, fetchView, onUnauthorized, show]);

  /** One tap. Duplicate taps are ignored while it is being handled. */
  const change = useCallback(async (item: DeliveryItem, target: Status, photo?: Photo) => {
    if (savingRef.current || rerouteBusy.current || !roundId) return;
    const id = roundId;
    savingRef.current = true;
    setSaving({ id: item.id, target }); setNote(null); setToast(null);
    try {
      let queue = await enqueue(session.username, item, target, photo);
      if (offline) show(queue); else queue = await flush();
      if (current.current !== id) return;  // the rider moved to another round
      const mine = queue.find((c) => c.username === session.username && c.order_id === item.id);
      if (mine) { if (!mine.refused) setToast(waitingToast(item, target)); return; }
      setToast({ saved: `${item.order_code} saved as ${target}.`, shown: SAID[target] });
      dismissResult.current();  // an earlier recalculation message is about the route as it was before this change
    } catch {
      setNote({ kind: "error", text: "Not saved on this phone. Try again." });   // its storage is full or blocked: never pretend it is queued
    } finally {
      savingRef.current = false;
      setSaving(null); cancel();
    }
  }, [roundId, session.username, offline, flush, show, cancel]);

  // Whatever waits is sent when the page opens, when the connection or the page comes back, and every 15 seconds while it is open.
  const waiting = count > 0;
  useEffect(() => {
    if (!online) return;
    const go = async () => {
      if (document.hidden || savingRef.current) return;
      const before = (await update().catch(() => [])).filter((c) => c.username === session.username && !c.refused);
      if (before.length === 0) return;
      const left = await flush(true);
      const n = new Set(before.filter((c) => !left.some((o) => o.order_id === c.order_id && o.username === c.username)).map((c) => c.order_id)).size;
      if (n > 0) setToast({ shown: n === 1 ? "1 update saved" : `${n} updates saved` });
    };
    void go();
    document.addEventListener("visibilitychange", go);
    const timer = waiting ? setInterval(go, RETRY_MS) : undefined;
    return () => { document.removeEventListener("visibilitychange", go); clearInterval(timer); };
  }, [online, waiting, session.username, flush]);

  // 4D: the rider's own recalculation. While it runs (or locates, or checks), status and setup actions wait.
  const rr = useReroute({ roundId, view, reload: reloadForReroute, onUnauthorized, online, statusBusy: saving !== null || count > 0 });
  rerouteBusy.current = rr.busy;
  dismissResult.current = rr.retire;   // a confirmed status change retires an old message, never one still unresolved

  const actions: StatusActions = {
    saving, blocked: rr.busy, proof, waiting: new Set(unsent.map((c) => c.order_id)),
    change: (item, target, photo) => { void change(item, target, photo); },
    take, cancel,
  };

  const select = (id: string) => setParams((p) => { const next = new URLSearchParams(p); next.set("round", id); return next; });

  /** "Done" on a finished round: open another round that still has something to do, if there is one. */
  const finish = () => {
    loadRounds().then((all) => {
      const open = all.findLast((r) => r.round_id !== roundId && unfinished(r));
      if (open) select(open.round_id); else setToast({ shown: "No other deliveries" });
    }).catch(fail("Could not load your rounds."));
  };

  const shown = view && view.round_id === roundId ? withQueue(view, unsent) : null;
  const complete = !!shown && nextDelivery(shown).kind === "done";
  const frame = (children: ReactNode) => (
    <Shell session={session} onSignOut={onSignOut} queued={count} onSync={() => void flush()}
      status={offline ? <StatusDot tone="amber" className="text-left">Offline{shown && ` · route from ${loadedAt}`}{queuedText(count)}</StatusDot>
        : count > 0 ? <StatusDot tone="blue">{syncing ? "Syncing" : "Online"}{queuedText(count)}</StatusDot>
        : !taking ? <StatusDot tone="amber">Not taking rounds</StatusDot>
        : !complete && <StatusDot tone="green">Online</StatusDot>}>
      <Offers rounds={all?.filter((r) => r.offer) ?? []} onAnswered={(accepted) => { if (accepted && complete) select(accepted); refresh(); }} onUnauthorized={onUnauthorized} />
      {children}
      <Availability session={session} online={taking} onChange={setTaking} onUnauthorized={onUnauthorized} />
    </Shell>
  );
  const problem = error && <p role="alert" className="mt-4"><StatusDot tone="red">{error}</StatusDot></p>;

  if (rounds === null) return frame(problem || <p role="status" className="mt-8 text-rw-muted">Loading…</p>);
  if (rounds.length === 0) {
    return frame(all!.length === 0 && <h1 className="mt-8 text-[34px] font-extrabold leading-[1.05] tracking-[-0.035em]" data-testid="no-rounds">You are not part of any round yet</h1>);
  }

  const setup = selected?.participating && (
    <section id="my-destination" aria-label="Destination">
      <DestinationCard key={selected.round_id} roundId={selected.round_id} state={selected.confirmation} onUnauthorized={onUnauthorized} onChanged={refresh} disabled={rr.busy} />
    </section>
  );
  const link = "flex min-h-11 items-center underline underline-offset-4";
  // What needs the rider, one line each, above the stop. Everything here is server state; the details are further down the page.
  const open = rounds.filter(unfinished);
  const notices = (
    <div className="mt-3 empty:hidden">
      {open.length > 1 && <RoundSelect value={roundId} onChange={select}
        rounds={rounds.filter((r) => unfinished(r) || r.round_id === roundId).reverse().map((r) => ({ id: r.round_id, created_at: r.created_at, left: r.orders.pending + r.orders.postponed }))} />}
      {problem}
      {note && <p role={note.kind === "error" ? "alert" : "status"} className="py-2"><StatusDot tone={note.kind === "error" ? "red" : "amber"}>{note.text}</StatusDot></p>}
      {shown && <NotSaved refused={refused} view={shown} onRetry={(item, target, photo) => void change(item, target, photo)}
        onDismiss={(c) => { update((q) => q.filter((o) => o.op_id !== c.op_id)).then(show, () => undefined); }} />}
      {shown && <Pickup view={shown} disabled={offline} onDone={refresh} onUnauthorized={onUnauthorized} />}
      {rr.busy && <a href="#reroute" className={link}><StatusDot tone="blue">Recalculating your route…</StatusDot></a>}
      {shown?.setup && shown.setup.confirmation !== "confirmed" && nextDelivery(shown).kind !== "none" && <a href="#my-destination" className={link}><StatusDot tone="amber">Confirm your destination</StatusDot></a>}
      {shown?.plan?.rider_route?.awaiting_recalculation && shown.setup?.confirmation === "confirmed" && (
        <a href="#reroute" className={link}><StatusDot tone="amber">Destination changed</StatusDot></a>
      )}
    </div>
  );

  return frame(
    <>
      <Toast toast={toast} />
      {shown ? (
        <DeliveryView view={shown} actions={actions} notices={notices} onDone={finish}
          rerouteSlot={<>
            {shown.participating && <RerouteSection view={shown} rr={rr} online={online} />}
            {setup}
          </>} />
      ) : (
        <>{notices}{error ? <div className="mt-6">{setup}</div> : <p role="status" className="mt-8 text-rw-muted">Loading deliveries…</p>}</>
      )}
    </>,
  );
}
