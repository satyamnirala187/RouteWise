import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  api, ApiError, farPins, goods, KIND_LABEL, GOODS_PLACES, type AdminOrder, type FarPin, type GoodsPlace, type Plan, type PlanningRun, type PlanRoute, type PlanVersion, type RoundRider,
  type RunState, type SkippedRow, type StopGroupOverview,
} from "../api";
import ImportSheet from "../components/ImportSheet";
import { BulkAssign, PlanningBadges, StopGroups, type Refreshed } from "../components/OrderTools";
import OfficeRiders from "../components/OfficeRiders";
import OrderEditor from "../components/OrderEditor";
import PlanOptions from "../components/PlanOptions";
import RoundSetup from "../components/RoundSetup";
import { blackPill, Card, cardTitle, inputClass, PageHeader, primaryButton, quietButton, Sheet, StatusDot, Track, type Tone } from "../ui/primitives";
import { isTerminal, km, pollRun, unevenWarning } from "../planning";
import { useErrorHandler, useRounds } from "../useRounds";

const label = "text-[13px] font-bold uppercase tracking-[0.04em] text-rw-muted";
type Drawer = { kind: "fix" | "order"; id: string } | { kind: "row"; row: SkippedRow } | { kind: "setup" | "plan" | "office" } | null;
const TOOL_TITLE = { setup: "Round setup", plan: "Plan options", office: "Office & riders" };
type Problem = { title: string; message: string; details: string[] };

const PLAN_TEXT: Record<"none" | "running" | "stale" | "ready" | "issued", { subtitle: string; flow: string; rail: string; tone: Tone }> = {
  none: { subtitle: "Plan not made", flow: "Waiting", rail: "Waiting", tone: "blue" },
  running: { subtitle: "Planning", flow: "Planning", rail: "Planning", tone: "blue" },
  stale: { subtitle: "Plan out of date", flow: "Out of date", rail: "Out of date", tone: "amber" },
  ready: { subtitle: "Plan ready", flow: "Ready to issue", rail: "Ready", tone: "blue" },
  issued: { subtitle: "Plan issued", flow: "Issued", rail: "Issued", tone: "green" },
};
const RUN_PROBLEM: Partial<Record<RunState, string>> = { failed: "Plan failed", stale: "Round changed during planning", interrupted: "Planning interrupted" };
const POLL_MS = 16 * 60_000;   // longer than the server's own limit (15 min), after which it reports the run as interrupted

/** "98XXX XXXXX": enough to recognise a customer, never the whole number. Short or odd values show nothing. */
export function maskPhone(contact: string): string | null {
  const digits = contact.replace(/\D/g, "");
  return digits.length >= 8 ? `${digits.slice(0, 2)}XXX XXXXX` : null;
}
const needsFix = (o: AdminOrder) => o.status !== "Not delivered" && (o.location.state !== "resolved" || o.location.in_service_area === false);
const riderReady = (r: RoundRider) => r.confirmation.state === "confirmed" && r.issues.length === 0;
const minutes = (s: number) => Math.max(1, Math.round(s / 60));

function Flow({ rule, name, value }: { rule: "teal" | "blue" | "yellow"; name: string; value: string }) {
  const bar = { teal: "bg-rw-teal", blue: "bg-rw-blue", yellow: "bg-rw-yellow" }[rule];
  return (
    <div className="relative min-w-0 rounded-[15px] border-2 border-rw-ink bg-rw-sidebar px-4 pb-[9px] pt-[15px]">
      <span aria-hidden="true" className={`absolute -top-0.5 left-3 right-3 h-1.5 ${bar}`} />
      <p className={`${label} leading-none`}>{name}</p>
      <p className="mt-2 break-words text-[19px] font-extrabold leading-none tracking-[-0.03em]">{value}</p>
    </div>
  );
}

/** Orders, Riders and Plan of one round on one page. The Phase 2-4 tools open in drawers over it. */
export default function PreparePage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const handle = useErrorHandler(onUnauthorized, setError, "Could not load the round.");
  const { rounds, roundId, select, reload } = useRounds(handle);
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);
  const [riders, setRiders] = useState<RoundRider[]>([]);
  const [groups, setGroups] = useState<StopGroupOverview | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [skipped, setSkipped] = useState<SkippedRow[]>([]);
  const [run, setRun] = useState<PlanningRun | null>(null);
  const [refusal, setRefusal] = useState<Problem | null>(null);
  const [far, setFar] = useState<FarPin[]>([]);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const selected = useRef<string | null>(null);   // the round on screen right now
  selected.current = roundId;
  const newest = useRef(0);                        // the most recent refresh; older answers are dropped
  const latest = useRef<Promise<Refreshed>>(Promise.resolve("obsolete"));

  /** Reload everything shown for one round. An answer applies only if it is the newest request for the selected round. */
  const refresh = useCallback((id: string, signal?: AbortSignal): Promise<Refreshed> => {
    if (id !== selected.current) return Promise.resolve("obsolete");
    const mine = ++newest.current;
    const onScreen = () => !signal?.aborted && id === selected.current;
    const request = (async (): Promise<Refreshed> => {
      try {
        const [o, rr, g, versions, runs, rows] = await Promise.all([
          api<AdminOrder[]>(`/api/admin/rounds/${id}/orders`, { signal }),
          api<RoundRider[]>(`/api/admin/rounds/${id}/riders`, { signal }),
          api<StopGroupOverview>(`/api/admin/rounds/${id}/stop-groups`, { signal }),
          api<PlanVersion[]>(`/api/admin/rounds/${id}/plans`, { signal }),
          api<PlanningRun[]>(`/api/admin/rounds/${id}/planning-runs`, { signal }),
          api<SkippedRow[]>(`/api/admin/rounds/${id}/skipped-rows`, { signal }),
        ]);
        const p = versions.some((v) => v.is_current) ? await api<Plan>(`/api/admin/rounds/${id}/plan`, { signal }) : null;
        if (!onScreen()) return "obsolete";
        if (mine !== newest.current) return latest.current;
        setOrders(o); setRiders(rr); setGroups(g); setPlan(p); setRun(runs[0] ?? null); setSkipped(rows); setError(null);
        return "applied";
      } catch (e) {
        if (!onScreen()) return "obsolete";
        if (mine !== newest.current) return latest.current;
        handle(e);
        return "failed";
      }
    })();
    latest.current = request;
    return request;
  }, [handle]);

  useEffect(() => {
    if (!roundId) return;
    setOrders(null); setRiders([]); setGroups(null); setPlan(null); setDrawer(null); setSkipped([]); setRun(null); setRefusal(null); setFar([]);
    const ac = new AbortController();
    refresh(roundId, ac.signal);
    return () => ac.abort();
  }, [roundId, refresh]);

  // Follow an unfinished run, also one found after a reload. The server's state decides how it ended.
  const activeRunId = run && !isTerminal(run.state) ? run.id : null;
  useEffect(() => {
    if (!activeRunId || !roundId) return;
    const ac = new AbortController();
    pollRun(activeRunId, { signal: ac.signal, maxMs: POLL_MS, onUpdate: (r) => { if (!isTerminal(r.state)) setRun(r); } })
      .then((res) => { if (res.kind === "done") return refresh(roundId); })
      .catch((e) => { if (!ac.signal.aborted) { setRun(null); handle(e); } });   // "Try again" reloads the run and follows it again
    return () => ac.abort();
  }, [activeRunId, roundId, refresh, handle]);

  /** One request about the round's plan. Whatever the answer, the page then shows what the server has. */
  async function planAction(path: "optimize" | "issue", json: object) {
    if (!roundId || busy) return;
    const id = roundId;
    setBusy(true); setRefusal(null); setFar([]);
    try {
      await api(`/api/admin/rounds/${id}/${path}`, { method: "POST", json });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onUnauthorized();
      if (id === selected.current) {
        const pins = e instanceof ApiError ? farPins(e) : [];
        if (pins.length > 0) setFar(pins);
        else setRefusal(e instanceof ApiError ? { title: "Not done", message: e.message, details: e.details } : { title: "Not confirmed", message: "The server did not answer.", details: [] });
      }
    }
    await refresh(id);
    setBusy(false);
  }
  const makePlan = (accepted: FarPin[] = []) => planAction("optimize", { confirmed_far_pins: accepted.map(({ id, version }) => ({ id, version })) });
  const issueRoutes = (plan_version: number) => planAction("issue", { plan_version });

  const close = () => { setDrawer(null); setRefusal(null); if (roundId) refresh(roundId); };   // a drawer may have changed anything on this page
  const saved = (o: AdminOrder) => {
    setOrders((l) => l && l.map((x) => (x.id === o.id ? o : x)));
    // The stop-group panel sends these versions: without this, grouping right after an edit is refused as out of date.
    const fresh = <T extends { id: string; version: number }>(x: T): T => (x.id === o.id ? { ...x, version: o.version } : x);
    setGroups((g) => g && { groups: g.groups.map((s) => ({ ...s, orders: s.orders.map(fresh) })), suggestions: g.suggestions.map((s) => ({ orders: s.orders.map(fresh) })) });
    if (roundId) refresh(roundId);
  };

  if (rounds === null) return error ? <p role="alert" className="text-rw-red">{error}</p> : <p role="status" className="text-rw-muted">Loading…</p>;
  const pickFile = () => picker.current?.click();
  const importer = (
    <>
      <input ref={picker} type="file" hidden aria-label="Excel file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      <ImportSheet file={file} onClose={() => setFile(null)} onImported={(id) => { setFile(null); reload(id); }} onUnauthorized={onUnauthorized} />
    </>
  );
  const importAction = <button type="button" className={`${primaryButton} w-full md:w-auto`} onClick={pickFile}>Import orders</button>;
  if (rounds.length === 0) {
    return (
      <>
        <PageHeader eyebrow="Today's round" title="Prepare the round." subtitle="No round yet" action={importAction} />
        <Card className="mt-6 grid min-h-[300px] place-items-center p-8 text-center">
          <div>
            <h2 className="text-2xl font-extrabold tracking-[-0.03em]">No round yet</h2>
            <p className="mt-2 text-base text-rw-muted">Import today's customers to begin.</p>
            <button type="button" className={`${blackPill} mt-6`} onClick={pickFile}>Import orders</button>
          </div>
        </Card>
        {importer}
      </>
    );
  }

  const list = orders ?? [];
  const names = Object.fromEntries(riders.map((r) => [r.rider_id, r.display_name]));
  const participating = riders.filter((r) => r.participating);
  const fix = list.filter(needsFix);
  const notReady = participating.filter((r) => !riderReady(r));
  const assigned = list.filter((o) => o.planning.assigned_rider_id).length;
  const planState = activeRunId ? "running" : !plan ? "none" : plan.out_of_date ? "stale" : plan.issued_at ? "issued" : "ready";
  const planText = PLAN_TEXT[planState];
  const problem: Problem | null = refusal ?? (run && RUN_PROBLEM[run.state] ? { title: RUN_PROBLEM[run.state]!, message: run.error?.message ?? "", details: run.error?.details ?? [] } : null);
  const byId = Object.fromEntries(list.map((o) => [o.id, o]));
  const { label: roundLabel, place = null } = rounds.find((r) => r.id === roundId) ?? {};
  const eyebrow = !roundLabel || roundLabel.startsWith("Today") ? "Today's round" : roundLabel;
  const open = (d: NonNullable<Drawer>) => () => setDrawer(d);

  const action = orders === null ? null
    : list.length === 0 ? importAction
    : activeRunId ? <button type="button" disabled className={`${primaryButton} w-full disabled:opacity-60 md:w-auto`}>Planning…</button>
    : fix.length > 0 ? <button type="button" className={`${primaryButton} w-full md:w-auto`} onClick={open({ kind: "fix", id: fix[0].id })}>{fix.length === 1 ? "Fix 1 order" : `Fix ${fix.length} orders`}</button>
    : planState === "issued" ? <Link to={`/admin/live?round=${roundId}`} className={`${primaryButton} w-full md:w-auto`}>Open Live</Link>
    : <button type="button" disabled={busy} className={`${primaryButton} w-full disabled:opacity-60 md:w-auto`} onClick={() => (planState === "ready" ? issueRoutes(plan!.version) : makePlan())}>
        {planState === "ready" ? "Issue routes" : plan ? "Re-plan" : "Make plan"}
      </button>;

  const drawerOrder = drawer && "id" in drawer ? byId[drawer.id] : undefined;
  const tool = drawer?.kind === "setup" || drawer?.kind === "plan" || drawer?.kind === "office" ? drawer.kind : null;
  const toolButton = "inline-flex min-h-11 items-center rounded-full border-2 border-rw-line px-4 text-[15px] font-bold";
  return (
    <>
      <PageHeader eyebrow={eyebrow} title="Prepare the round."
        subtitle={orders === null ? " " : `${place ? `Place ${place} · ` : ""}${list.length} orders · ${participating.length} riders · ${planText.subtitle}`}
        action={
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            {rounds.length > 1 && (
              <select aria-label="Round" value={roundId ?? ""} onChange={(e) => select(e.target.value)}
                className="min-h-11 w-full rounded-full border-2 border-rw-ink bg-rw-card px-5 text-base font-bold text-rw-ink md:h-[45px] md:w-auto">
                {rounds.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            )}
            {action}
          </div>
        } />
      {error && (
        <p role="alert" className="mt-4 flex flex-wrap items-center gap-2">
          <StatusDot tone="red">{error}</StatusDot>
          <button type="button" onClick={() => roundId && refresh(roundId)} className={`${quietButton} underline`}>Try again</button>
        </p>
      )}
      {orders === null ? (!error && <p role="status" className="mt-6 text-rw-muted">Loading…</p>) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_293px] lg:gap-[33px]">
          <div className="min-w-0 space-y-5">
            <div className="grid gap-3 sm:grid-cols-3 sm:gap-4" role="group" aria-label="Round summary" data-testid="readiness">
              <Flow rule="yellow" name="Orders" value={list.length === 0 ? "None" : fix.length > 0 ? `${fix.length} ${fix.length === 1 ? "needs" : "need"} fixing` : `${list.length} ready`} />
              <Flow rule="teal" name="Riders" value={participating.length === 0 ? "None" : notReady.length > 0 ? `${notReady.length} not ready` : `${participating.length} ready`} />
              <Flow rule="blue" name="Plan" value={planText.flow} />
            </div>
            {problem && !activeRunId && (
              <Card className="p-5" label="Planning problem">
                <div role="alert" data-testid="plan-problem">
                  <p><StatusDot tone="red">{problem.title}</StatusDot></p>
                  <p className="mt-1 break-words text-rw-muted">{problem.message}</p>
                  {problem.details.length > 0 && <ul className="mt-1 list-disc break-words pl-5 text-rw-muted">{problem.details.map((d) => <li key={d}>{d}</li>)}</ul>}
                </div>
              </Card>
            )}
            <div className="flex flex-wrap gap-2" role="group" aria-label="Round tools">
              {list.length > 0 && <button type="button" className={toolButton} onClick={pickFile}>Import orders</button>}
              <button type="button" className={toolButton} onClick={open({ kind: "setup" })}>Round setup</button>
              <button type="button" className={toolButton} onClick={open({ kind: "plan" })}>Plan options</button>
              <button type="button" className={toolButton} onClick={open({ kind: "office" })}>Office &amp; riders</button>
            </div>
            {plan && !plan.issued_at && unevenWarning(plan) && <p role="alert" data-testid="uneven"><StatusDot tone="amber">{unevenWarning(plan)}</StatusDot></p>}
            {plan && <Routes plan={plan} orders={byId} stale={plan.out_of_date} onOrder={(id) => setDrawer({ kind: "order", id })} />}
            {skipped.length > 0 && <SkippedRows rows={skipped} onFix={(row) => setDrawer({ kind: "row", row })} />}
            <OrdersTable orders={list} names={names} onFix={(id) => setDrawer({ kind: "fix", id })} onOrder={(id) => setDrawer({ kind: "order", id })} />
            {roundId && participating.length > 0 && <BulkAssign key={`bulk-${roundId}`} roundId={roundId} orders={list} riders={participating} names={names} onDone={() => refresh(roundId)} onUnauthorized={onUnauthorized} />}
            {roundId && groups && <StopGroups key={`stop-groups-${roundId}`} roundId={roundId} overview={groups} onDone={() => refresh(roundId)} onUnauthorized={onUnauthorized} />}
          </div>

          <aside className="space-y-4 lg:mt-3" aria-label="Riders and plan">
            <Card className="p-5" label="Riders">
              <h2 className={cardTitle}>Riders</h2>
              <ul className="mt-3 space-y-3" data-testid="prepare-riders">
                {participating.map((r) => (
                  <li key={r.rider_id} className="flex items-center gap-3">
                    <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-full border border-rw-line bg-rw-deep text-sm font-extrabold">{r.display_name[0]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[17px] font-extrabold leading-tight">{r.display_name}</span>
                      <span className="block text-sm text-rw-muted">{r.destination ? KIND_LABEL[r.destination.kind] : "No destination"} · {r.offer === "open" ? "offered" : r.confirmation.state.replace("_", " ")}</span>
                    </span>
                    <StatusDot tone={riderReady(r) ? "green" : "amber"}>{riderReady(r) ? "Ready" : "Not ready"}</StatusDot>
                  </li>
                ))}
                {riders.filter((r) => r.offer === "rejected").map((r) => <li key={r.rider_id}><StatusDot tone="red">{r.display_name} rejected this round</StatusDot></li>)}
                {participating.length === 0 && <li className="text-rw-muted">No riders in this round.</li>}
              </ul>
            </Card>
            <Card rule="blue" className="p-5 pt-6" label="Plan">
              <h2 className={cardTitle}>Plan</h2>
              <p className="mt-3 flex items-baseline justify-between"><span className="text-[17px] text-rw-muted">Assigned</span><span className="text-xl font-extrabold">{assigned} / {list.length}</span></p>
              <Track className="mt-3 h-3" value={assigned} max={list.length} label="Orders assigned to riders" />
              <p className="mt-3" role="status"><StatusDot tone={planText.tone}>{planText.rail}</StatusDot></p>
            </Card>
          </aside>
        </div>
      )}

      <Sheet open={drawer?.kind === "fix" && !!drawerOrder} onClose={close} title="Fix pin" variant="drawer">
        {drawerOrder && <FixPin key={drawerOrder.id} order={drawerOrder} onSaved={saved} onUnauthorized={onUnauthorized} />}
      </Sheet>
      <Sheet open={drawer?.kind === "order" && !!drawerOrder} onClose={close} title={drawerOrder?.customer_name ?? "Order"} variant="drawer">
        {drawerOrder && <div className="mt-4"><OrderEditor key={drawerOrder.id} order={drawerOrder} place={place} riders={participating} onSaved={saved} onUnauthorized={onUnauthorized} /></div>}
      </Sheet>
      <Sheet open={drawer?.kind === "row"} onClose={close} title={drawer?.kind === "row" ? `Fix row ${drawer.row.row}` : ""} variant="drawer">
        {drawer?.kind === "row" && roundId && <FixRow roundId={roundId} place={place} row={drawer.row} onSaved={close} onUnauthorized={onUnauthorized} />}
      </Sheet>
      <Sheet open={far.length > 0} onClose={() => setFar([])} title={far.length === 1 ? "1 pin is far from a road" : `${far.length} pins are far from a road`} variant="sheet">
        <ul className="mt-4 max-h-[36dvh] overflow-y-auto" data-testid="far-pins">
          {far.map((p) => (
            <li key={p.id} className="flex items-center gap-3 border-b border-rw-divider py-1">
              <span className="min-w-0 flex-1 break-words text-base font-extrabold">{byId[p.id]?.customer_name ?? p.order_code}</span>
              <span className="text-base text-rw-muted">{p.distance_m} m</span>
              <button type="button" className={quietButton} aria-label={`Fix pin, ${byId[p.id]?.customer_name ?? p.order_code}`} onClick={() => { setFar([]); setDrawer({ kind: "fix", id: p.id }); }}>Fix pin</button>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex justify-end"><button type="button" className={blackPill} onClick={() => makePlan(far)}>Plan anyway</button></div>
      </Sheet>
      {importer}
      <Sheet open={!!tool} onClose={close} title={tool ? TOOL_TITLE[tool] : ""} variant="drawer" wide>
        <div className="mt-4">
          {tool === "setup" && <RoundSetup key={roundId} roundId={roundId!} place={place} onPlan={open({ kind: "plan" })} onUnauthorized={onUnauthorized} />}
          {tool === "plan" && <PlanOptions key={roundId} roundId={roundId!} onSetup={open({ kind: "setup" })} onUnauthorized={onUnauthorized} />}
          {tool === "office" && <OfficeRiders onUnauthorized={onUnauthorized} />}
        </div>
      </Sheet>
    </>
  );
}

function FixPin({ order, onSaved, onUnauthorized }: { order: AdminOrder; onSaved: (o: AdminOrder) => void; onUnauthorized: () => void }) {
  const phone = maskPhone(order.contact);
  return (
    <div className="mt-3">
      <p className="break-words text-[22px] font-extrabold tracking-[-0.03em]">{order.customer_name}</p>
      <p className="mt-1 break-words text-[17px] text-rw-muted">{order.product}</p>
      {phone && <p className="mt-3 text-[17px] text-rw-muted">Phone {phone}</p>}
      <div className="mt-5"><OrderEditor order={order} part="location" onSaved={onSaved} onUnauthorized={onUnauthorized} /></div>
      <p className="mt-4 min-h-6" role="status">
        {needsFix(order) ? <StatusDot tone="amber" className="text-[17px]">Pin not confirmed</StatusDot> : <StatusDot tone="green" className="text-[17px]">Pin confirmed</StatusDot>}
      </p>
    </div>
  );
}

/** The fix queue of a partial import: which rows were skipped and why. */
function SkippedRows({ rows, onFix }: { rows: SkippedRow[]; onFix: (row: SkippedRow) => void }) {
  return (
    <Card className="px-5 pb-3 pt-4" label="Skipped rows">
      <div className="flex items-baseline justify-between px-1"><h2 className={cardTitle}>Skipped rows</h2><p className="text-[15px] font-bold text-rw-muted">{rows.length}</p></div>
      <ul className="mt-1.5 max-h-[40dvh] overflow-y-auto" data-testid="skipped-rows">
        {rows.map((r) => (
          <li key={r.row} className="mb-1 flex items-center gap-3 rounded-[10px] bg-rw-highlight px-3 py-1">
            <span className="min-w-0 flex-1 break-words"><span className="font-extrabold">Row {r.row}</span> <span className="text-[15px] text-rw-muted">{r.reasons.join(" ")}</span></span>
            <button type="button" aria-label={`Fix row ${r.row}`} onClick={() => onFix(r)} className="inline-flex min-h-11 items-center rounded-full px-2"><StatusDot tone="amber">Fix row</StatusDot></button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The skipped row's values were never stored, so the admin enters them again; the row then becomes an order of this round. */
function FixRow({ roundId, place, row, onSaved, onUnauthorized }: { roundId: string; place: GoodsPlace | null; row: SkippedRow; onSaved: () => void; onUnauthorized: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const json = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError(null);
    try {
      await api(`/api/admin/rounds/${roundId}/skipped-rows/${row.row}`, { method: "POST", json });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      setError(err instanceof ApiError ? err.message : "The server did not answer.");
      setBusy(false);
    }
  }
  const field = (name: string, text: string, props: object = {}) => (
    <label className="block text-base font-bold">{text}<input name={name} className={`${inputClass} mt-1 font-normal`} {...props} /></label>
  );
  return (
    <form onSubmit={save} className="mt-3 space-y-4">
      <ul>{row.reasons.map((r) => <li key={r}><StatusDot tone="amber">{r}</StatusDot></li>)}</ul>
      {field("customer_name", "Name", { required: true })}
      {field("product", "Product", { required: true })}
      {field("quantity", "Quantity", { required: true, type: "number", min: 1, max: 9999, step: 1, inputMode: "numeric" })}
      {place && <label className="block text-base font-bold">Place
        <select name="place" required defaultValue="" className={`${inputClass} mt-1 font-normal`}><option value="" disabled>Choose</option>{GOODS_PLACES.map((p) => <option key={p}>{p}</option>)}</select>
      </label>}
      {field("contact", "Contact", { required: true, inputMode: "tel" })}
      {field("location_link", "Google Maps link")}
      {field("instructions", "Delivery instructions")}
      {error && <p role="alert"><StatusDot tone="red">{error}</StatusDot></p>}
      <button disabled={busy} className={`${blackPill} h-14 w-full text-lg disabled:opacity-40`}>Add order</button>
    </form>
  );
}

function OrdersTable({ orders, names, onFix, onOrder }: { orders: AdminOrder[]; names: Record<string, string>; onFix: (id: string) => void; onOrder: (id: string) => void }) {
  const th = `${label} px-3 pb-2 text-left`;
  const status = (o: AdminOrder): { tone: Tone; text: string } =>
    needsFix(o) ? { tone: "amber", text: "Fix pin" } : o.status === "Pending" ? { tone: "green", text: "Ready" } : { tone: o.status === "Completed" ? "green" : "amber", text: o.status };
  return (
    <Card className="px-5 pb-3 pt-4" label="Orders">
      <div className="flex items-baseline justify-between px-1"><h2 className={cardTitle}>Orders</h2><p className="text-[15px] font-bold text-rw-muted">{orders.length} customers</p></div>
      <div className="relative mt-1.5 max-h-[70dvh] overflow-y-auto md:max-h-[560px]">
        <table className="w-full border-separate border-spacing-0 max-md:block">
          <thead className="max-md:sr-only"><tr><th className={`${th} w-[50%]`}>Customer</th><th className={`${th} w-[28%]`}>Product</th><th className={`${th} w-[22%]`}>Status</th></tr></thead>
          <tbody className="max-md:block">
            {orders.map((o) => {
              const s = status(o), fix = needsFix(o);
              return (
                <tr key={o.id} data-testid="order-row" className={`max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-3 max-md:px-3 max-md:py-2 ${fix ? "[&>td]:bg-rw-highlight [&>td:first-child]:rounded-l-[10px] [&>td:last-child]:rounded-r-[10px] max-md:rounded-[10px] max-md:bg-rw-highlight" : ""}`}>
                  <td className="min-w-0 border-b border-rw-divider px-3 py-[11px] max-md:col-start-1 max-md:border-0 max-md:p-0">
                    <button type="button" onClick={() => onOrder(o.id)} aria-label={`Edit ${o.customer_name}`} className="block min-h-11 w-full min-w-0 text-left max-md:min-h-0">
                      <span className="font-mono text-xs text-rw-muted">{o.order_code}</span>
                      <span className="block break-words text-[17px] font-extrabold leading-tight">{o.customer_name}</span>
                    </button>
                    <span className="flex flex-wrap gap-1 empty:hidden"><PlanningBadges order={o} names={names} /></span>
                  </td>
                  <td className="min-w-0 break-words border-b border-rw-divider px-3 py-[11px] text-[15px] text-rw-muted max-md:col-start-1 max-md:border-0 max-md:p-0"><span className="sr-only md:hidden">Product: </span>{goods(o)}</td>
                  <td className="border-b border-rw-divider px-3 py-[11px] max-md:col-start-2 max-md:row-start-1 max-md:border-0 max-md:p-0">
                    {fix
                      ? <button type="button" aria-label={`Fix pin, ${o.customer_name}`} onClick={() => onFix(o.id)} className="-m-2 inline-flex min-h-11 items-center rounded-full p-2 text-base"><StatusDot tone={s.tone}>{s.text}</StatusDot></button>
                      : <StatusDot tone={s.tone}><span className="sr-only">Status: </span>{s.text}</StatusDot>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Routes({ plan, orders, stale, onOrder }: { plan: Plan; orders: Record<string, AdminOrder>; stale: boolean; onOrder: (id: string) => void }) {
  const rule = ["teal", "blue", "yellow"] as const;
  const state = (r: PlanRoute): { tone: Tone; text: string } =>
    r.rider_route?.awaiting_recalculation ? { tone: "amber", text: "Awaiting recalculation" } : stale ? { tone: "amber", text: "Out of date" } : plan.issued_at ? { tone: "green", text: "Route issued" } : { tone: "blue", text: "Route ready" };
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-[26px]" data-testid="routes">
      {plan.routes.map((r, i) => {
        const st = state(r);
        return (
          <Card key={r.rider_id} rule={rule[i % 3]} className="min-w-0 p-5 pt-6" label={`${r.rider ?? "Rider"}'s route`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="min-w-0 break-words text-[25px] font-extrabold tracking-[-0.03em]">{r.rider ?? "Rider"}</h2>
              <p className="text-base font-bold text-rw-muted" data-testid="route-distance">{km(r.road_distance_m)} · ≈ {minutes(r.road_duration_s)} min</p>
            </div>
            <ol className="mt-4 space-y-[17px]">
              {r.stops.map((stop) => (
                <li key={stop.seq} className="flex items-start gap-3" data-testid="route-stop">
                  <span aria-hidden="true" className="mt-0.5 grid size-[30px] shrink-0 place-items-center rounded-full bg-rw-ink text-sm font-extrabold text-rw-paper">{stop.seq}</span>
                  <span className="min-w-0">
                    {stop.orders.map((ref) => {
                      const o = orders[ref.id];
                      return (
                        <button key={ref.id} type="button" onClick={() => onOrder(ref.id)} className="block min-h-11 w-full min-w-0 text-left">
                          <span className="block break-words text-[17px] font-extrabold leading-tight" data-testid="stop-order">{o?.customer_name ?? ref.order_code}</span>
                          {o && <span className="block break-words text-[15px] text-rw-muted">{goods(o)}</span>}
                        </button>
                      );
                    })}
                  </span>
                </li>
              ))}
              {r.stops.length === 0 && <li className="text-rw-muted">No orders</li>}
            </ol>
            <p className="mt-3"><StatusDot tone={st.tone}>{st.text}</StatusDot></p>
          </Card>
        );
      })}
    </div>
  );
}
