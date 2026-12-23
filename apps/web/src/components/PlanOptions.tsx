import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, farPins, type AdminOrder, type FarPin, type Mode, type Plan, type PlanningRun, type PlanVersion, type Readiness } from "../api";
import { FIX, isTerminal, km, pollRun, RUN_STATE_LABEL } from "../planning";
import { blackPill, outlinePill, quietButton, StatusDot } from "../ui/primitives";
import { useErrorHandler } from "../useRounds";
import PlanView from "./PlanView";
import { Message, Section, type Note } from "./ui";

const MODES: { mode: Mode; title: string; text: string }[] = [
  { mode: "smart", title: "Smart", text: "Shortest total road distance within each rider's capacity." },
  { mode: "equal", title: "Equal", text: "Near-equal order counts within capacity. The plan says so if it could not be met." },
  { mode: "manual", title: "Manual", text: "Every Pending order needs an owner lock (Bulk assign). Only the order of stops is planned." },
];

type Refusal = { code?: string; message: string; details: string[]; far?: FarPin[] } | null;

// A mode save still on its way when the drawer is closed: the reopened drawer waits for it, so it never plans with a mode it does not show.
const modeSaves = new Map<string, Promise<void>>();

/** Distribution mode, readiness, planning runs and plan versions of one round (mounted per round, inside a Prepare drawer). */
export default function PlanOptions({ roundId, onSetup, onUnauthorized }: { roundId: string; onSetup: () => void; onUnauthorized: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const handle = useErrorHandler(onUnauthorized, setError, "Could not load planning.");
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [orders, setOrders] = useState<Record<string, AdminOrder>>({});
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [history, setHistory] = useState<PlanVersion[]>([]);
  const [viewing, setViewing] = useState<Plan | null>(null);
  const [run, setRun] = useState<PlanningRun | null>(null);
  const [refusal, setRefusal] = useState<Refusal>(null);
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [pendingMode, setPendingMode] = useState<Mode | null>(null);   // shown while it is being saved
  const loadSeq = useRef(0);                                            // a load that a later load or a mode save superseded is dropped
  const refreshAc = useRef<AbortController | null>(null);
  const base = `/api/admin/rounds/${roundId}`;

  const loadPlans = useCallback(async (signal?: AbortSignal, withRun = false) => {
    const seq = ++loadSeq.current;
    await modeSaves.get(roundId);
    const [r, o, h, runs] = await Promise.all([
      api<Readiness>(`${base}/readiness`, { signal }),
      api<AdminOrder[]>(`${base}/orders`, { signal }),
      api<PlanVersion[]>(`${base}/plans`, { signal }),
      withRun ? api<PlanningRun[]>(`${base}/planning-runs`, { signal }) : null,
    ]);
    const p = h.some((v) => v.is_current) ? await api<Plan>(`${base}/plan`, { signal }) : null;
    if (signal?.aborted || seq !== loadSeq.current) return;
    setReadiness(r); setOrders(Object.fromEntries(o.map((x) => [x.id, x]))); setHistory(h); setPlan(p); setCheckedAt(new Date()); setError(null);
    // A polled run that already finished is never set back to an older, unfinished snapshot.
    if (runs) setRun((prev) => { const next = runs[0] ?? null; return prev && next && prev.id === next.id && isTerminal(prev.state) && !isTerminal(next.state) ? prev : next; });
  }, [roundId, base]);

  /** Reload readiness, orders, plans and the latest run. A newer refresh aborts an unfinished one. */
  const refresh = useCallback(async () => {
    refreshAc.current?.abort();
    const ac = new AbortController();
    refreshAc.current = ac;
    setRefreshing(true);
    try {
      await loadPlans(ac.signal, true);
    } catch (e) {
      if (!ac.signal.aborted) handle(e);
    } finally {
      if (refreshAc.current === ac) { refreshAc.current = null; setRefreshing(false); }
    }
  }, [loadPlans, handle]);

  useEffect(() => {
    refresh();
    // Riders confirm in their own sessions: refresh when the admin comes back to this tab or window. Nothing polls while idle.
    const onFocus = () => {
      if (document.visibilityState === "visible" && !refreshAc.current && !modeSaves.has(roundId)) refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      refreshAc.current?.abort(); refreshAc.current = null;
      window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus);
    };
  }, [roundId, refresh]);

  // Bounded polling of an unfinished run. Stops on a terminal state, when the drawer closes (abort),
  // on session expiry (401 → sign-in) and after the time budget.
  const activeRunId = run && !isTerminal(run.state) ? run.id : null;
  useEffect(() => {
    if (!activeRunId) return;
    const ac = new AbortController();
    pollRun(activeRunId, { signal: ac.signal, onUpdate: (r) => setRun(r) }).then(async (res) => {
      // Not tied to this effect's signal: reaching a terminal state ends the effect itself.
      if (res.kind === "done") await loadPlans();
      if (res.kind === "timeout") setNote({ kind: "warn", text: "Still planning after several minutes. Refresh later to see the result." });
    }).catch(handle);
    return () => ac.abort();
  }, [activeRunId, loadPlans, handle]);

  async function optimize(accepted: FarPin[] = []) {
    setBusy(true); setRefusal(null); setNote(null);
    try {
      setRun(await api<PlanningRun>(`${base}/optimize`, { method: "POST", json: { confirmed_far_pins: accepted.map(({ id, version }) => ({ id, version })) } }));
      setViewing(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onUnauthorized();
      setRefusal(e instanceof ApiError ? { code: e.code, message: e.message, details: e.details, far: farPins(e) } : { message: "Could not start planning.", details: [] });
      loadPlans(undefined, e instanceof ApiError && e.code === "RUN_IN_PROGRESS").catch(handle);
    } finally {
      setBusy(false);
    }
  }

  async function setMode(mode: Mode) {
    if (!readiness || modeSaves.has(roundId) || readiness.mode === mode) return;
    setPendingMode(mode);  // shown at once, with the mode controls and Optimize disabled
    setNote(null); setRefusal(null);
    loadSeq.current++;  // loads already in flight predate this change and are dropped
    let failure: unknown = null;
    const save = api(`${base}/mode`, { method: "PUT", json: { mode } }).then(() => undefined, (e) => { failure = e; });
    modeSaves.set(roundId, save);
    await save;
    modeSaves.delete(roundId);
    if (failure instanceof ApiError && failure.status === 401) return onUnauthorized();
    if (failure) setPendingMode(readiness.mode);
    await loadPlans().catch(handle);  // the server's state, after success or failure
    setPendingMode(null);
    setNote(failure
      ? { kind: "error", text: `The mode was not changed: ${failure instanceof ApiError ? failure.message.replace(/\.?$/, ".") : "The server could not be reached."} The mode shown is the one saved on the server.` }
      : { kind: "ok", text: `Mode set to ${mode}.` });
  }

  const view = (version: number) => api<Plan>(`${base}/plans/${version}`).then(setViewing).catch(handle);

  const running = run !== null && !isTerminal(run.state);
  const r = readiness;
  const limits = r?.planning_limits;
  const tooMany = r && limits ? r.pending_orders > limits.max_pending_orders : false;
  const tooManyRiders = r && limits ? r.riders.participating > limits.max_riders : false;
  const reasons: string[] = [];
  if (r) {
    if (!r.ready) reasons.push("finish the readiness checklist");
    if (r.pending_orders === 0) reasons.push("there are no Pending orders");
    if (tooMany || tooManyRiders) reasons.push("the round is larger than the per-run limits");
  }
  if (running) reasons.push("a run is in progress");
  const savingMode = pendingMode !== null;
  if (savingMode) reasons.push("the distribution mode is being saved");
  const canOptimize = !!r && reasons.length === 0 && !busy;
  const shownMode = pendingMode ?? r?.mode;
  const failed = run && isTerminal(run.state) && run.state !== "succeeded" ? run : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className={outlinePill} disabled={refreshing || savingMode} onClick={refresh}>Refresh readiness</button>
        <p role="status" className="text-sm text-rw-muted" data-testid="refresh-status">
          {refreshing ? "Checking…" : checkedAt ? `Readiness checked at ${checkedAt.toLocaleTimeString()}.` : ""}
        </p>
      </div>
      {error && <p role="alert"><StatusDot tone="red">{error}</StatusDot></p>}
      {!r ? (!error && <p role="status" className="text-rw-muted">Loading…</p>) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <Section title="Readiness" testId="readiness-checklist">
              <ul className="space-y-3">
                <Check ok={r.orders_ready} text={r.orders_ready ? `All ${r.orders} orders have a valid pin` : `${r.blockers.length} of ${r.orders} orders need a valid pin`}>
                  {r.blockers.length > 0 && <ul className="mt-1 list-disc pl-5 text-rw-muted">{r.blockers.map((b) => <li key={b.order_code}>{b.order_code}: {b.reason}</li>)}</ul>}
                </Check>
                <Check ok={r.pending_orders > 0 && !tooMany} text={`${r.pending_orders} Pending order(s) to plan (limit ${limits!.max_pending_orders} per run)`} />
                <Check ok={r.configuration_blockers.length === 0 && !tooManyRiders}
                  text={`${r.riders.participating} participating rider(s), ${r.riders.confirmed} confirmed (limit ${limits!.max_riders} per run)`}>
                  {r.configuration_blockers.length > 0 && (
                    <>
                      <ul className="mt-1 list-disc pl-5 text-rw-muted" data-testid="configuration-blockers">
                        {r.configuration_blockers.map((b, i) => <li key={`${b.code}-${b.rider_id ?? i}`}>{b.reason}</li>)}
                      </ul>
                      <button type="button" className={`${quietButton} -ml-3 underline`} onClick={onSetup}>Round setup</button>
                    </>
                  )}
                </Check>
              </ul>
              <p className="mt-3 text-sm text-rw-muted" data-testid="limits">
                Limits per run: up to {limits!.max_pending_orders} Pending orders, {limits!.max_riders} riders and {limits!.max_locations} distinct road
                points, with up to three attempts of {limits!.solve_seconds} s.
              </p>
            </Section>

            <Section title="Distribution mode">
              <fieldset disabled={running || savingMode} aria-describedby="mode-status">
                <legend className="sr-only">Distribution mode</legend>
                <div className="space-y-2">
                  {MODES.map((m) => (
                    <label key={m.mode} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[13px] border-2 p-3 ${shownMode === m.mode ? "border-rw-ink bg-rw-paper" : "border-rw-line"}`}>
                      <input type="radio" name="mode" value={m.mode} checked={shownMode === m.mode} onChange={() => setMode(m.mode)} className="mt-0.5 size-5 shrink-0 accent-rw-ink" />
                      <span><span className="font-extrabold">{m.title}</span><span className="block text-sm text-rw-muted">{m.text}</span></span>
                    </label>
                  ))}
                </div>
                <p id="mode-status" role="status" className="mt-2 text-sm text-rw-muted empty:hidden" data-testid="mode-status">{savingMode ? "Saving the distribution mode…" : ""}</p>
              </fieldset>
              <button type="button" className={`${blackPill} mt-4 w-full disabled:opacity-40 sm:w-auto`} disabled={!canOptimize} onClick={() => optimize()}
                aria-describedby="optimize-why">{running ? "Planning…" : "Optimize routes"}</button>
              <p id="optimize-why" className="mt-2 text-sm text-rw-muted empty:hidden" data-testid="optimize-why">
                {reasons.length > 0 && `Optimize is unavailable: ${reasons.join("; ")}.`}
              </p>
            </Section>
          </div>

          <Message note={note} />
          {refusal && (
            <div role="alert" data-testid="refusal" className="rounded-[13px] border-2 border-rw-line p-4">
              <StatusDot tone="red">Planning was not started{refusal.code ? ` (${refusal.code})` : ""}: {refusal.message}</StatusDot>
              <Problem details={refusal.details} code={refusal.code} />
              {!!refusal.far?.length && <button type="button" className={`${outlinePill} mt-2`} disabled={!canOptimize} onClick={() => optimize(refusal.far)}>Plan anyway</button>}
              <p className="mt-1 text-rw-muted">Nothing was saved{plan ? `; the current plan (version ${plan.version}) is unchanged` : ""}.</p>
            </div>
          )}
          {run && <RunPanel run={run} plan={plan ?? null} />}

          {viewing ? (
            <div className="space-y-3">
              <button type="button" className={outlinePill} onClick={() => setViewing(null)}>Back to the current plan</button>
              <PlanView plan={viewing} orders={orders} title={viewing.is_current ? "Current plan" : `History: version ${viewing.version}`} />
            </div>
          ) : !plan ? <p className="text-rw-muted" data-testid="no-plan">No plan yet.</p> : (
            <PlanView plan={plan} orders={orders}
              title={running ? "Current plan (previous result; a new run is in progress)" : failed ? "Current plan (the latest run did not replace it)" : "Current plan"} />
          )}

          {history.length > 0 && (
            <Section title="Version history" testId="plan-history">
              <ul className="divide-y divide-rw-divider">
                {history.map((v) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                    <span className="font-extrabold">Version {v.version}</span>
                    <span className="text-sm text-rw-muted">{new Date(v.created_at).toLocaleString()} · {v.mode} · {v.planned_orders ?? 0} orders · {v.total_road_distance_m != null ? km(v.total_road_distance_m) : "—"}</span>
                    {v.is_current && <StatusDot tone="green">Current</StatusDot>}
                    {v.out_of_date && <StatusDot tone="amber">Out of date</StatusDot>}
                    {v.progress_since_plan && <StatusDot tone="blue">Deliveries updated</StatusDot>}
                    <button type="button" className={`${quietButton} ml-auto underline`} onClick={() => view(v.version)}
                      aria-label={`View version ${v.version}`}>View</button>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function Check({ ok, text, children }: { ok: boolean; text: string; children?: ReactNode }) {
  return (
    <li data-testid="check" data-ok={ok}>
      <StatusDot tone={ok ? "green" : "amber"}><span className="sr-only">{ok ? "Done: " : "To do: "}</span>{text}</StatusDot>
      {children && <div className="pl-4">{children}</div>}
    </li>
  );
}

/** What went wrong in detail, and how to fix it. */
function Problem({ details, code }: { details: string[]; code?: string }) {
  return (
    <>
      {details.length > 0 && <ul className="mt-1 list-disc break-words pl-5 text-rw-muted">{details.map((d) => <li key={d}>{d}</li>)}</ul>}
      {code && FIX[code] && <p className="mt-1">{FIX[code]}</p>}
    </>
  );
}

function RunPanel({ run, plan }: { run: PlanningRun; plan: Plan | null }) {
  const requested = new Date(run.requested_at).toLocaleTimeString();
  const ended = isTerminal(run.state), ok = run.state === "succeeded";
  return (
    <div role={ended && !ok ? "alert" : "status"} data-testid="run-status" data-state={run.state} className="rounded-[13px] border-2 border-rw-line p-4">
      {!ended ? <StatusDot tone="blue">{RUN_STATE_LABEL[run.state]}… (requested {requested}, {run.mode} mode)</StatusDot>
        : ok ? <StatusDot tone="green">Latest run (requested {requested}): plan version {run.plan_version} saved.</StatusDot>
        : (
          <>
            <StatusDot tone="red">Latest run (requested {requested}): {RUN_STATE_LABEL[run.state]}.</StatusDot>
            {run.error && <p className="mt-1">{run.error.message}</p>}
            <Problem details={run.error?.details ?? []} code={run.error?.code} />
            <p className="mt-1 text-rw-muted">{plan ? `The plan below is still version ${plan.version} from before this run; it was not replaced.` : "No plan has been saved for this round."}</p>
          </>
        )}
    </div>
  );
}
