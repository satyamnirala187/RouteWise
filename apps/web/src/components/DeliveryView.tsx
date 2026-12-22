import type { ReactNode } from "react";
import { type DeliveryItem, type DeliveryView as View, type Status } from "../api";
import { directionsLink, telLink } from "../links";
import { nextDelivery, type NextDelivery } from "../next";
import { maskPhone } from "../pages/PreparePage";
import { blackPill, outlinePill, StatusDot, Track } from "../ui/primitives";
import RouteCard from "./RouteCard";

// The rider's own deliveries for one round. The first screen is one stop at a time: Navigate, then Call and Completed, then
// Customer unavailable, with the full route folded at its end. Pending orders follow the rider's saved route; an out-of-date
// route is shown as the saved order, never as a new one. Links are plain links the rider taps; the page owns the status
// changes (one save at a time) and shows a change only once the server has confirmed it.

/** Status actions, owned by the page (one save at a time). */
export interface StatusActions {
  saving: { id: string; target: Status } | null;  // the one save in flight; every status button waits
  confirming: string | null;                       // order id awaiting "Yes, delivered"
  failed: { id: string; target: Status; message: string } | null;  // save not confirmed (network); retry offered
  change: (item: DeliveryItem, target: Status) => void;
  confirm: (id: string | null) => void;
  retry: () => void;
  blocked?: boolean;  // 4D: the route is being recalculated or located; every status action waits
}

const big = "flex min-h-14 items-center justify-center rounded-full border-2 text-lg font-extrabold disabled:opacity-40";
const ink = `${big} min-h-[58px] w-full border-rw-ink bg-rw-ink text-xl text-rw-paper`;
const teal = "border-rw-tealdark/40 bg-rw-teal text-rw-ink";
const title = "text-[34px] font-extrabold leading-[1.05] tracking-[-0.035em]";

export default function DeliveryView({ view, actions, notices, rerouteSlot, onDone }: {
  view: View; actions?: StatusActions; notices?: ReactNode; rerouteSlot?: ReactNode; onDone?: () => void;
}) {
  const next = nextDelivery(view);
  const pending = view.sequence.reduce((n, s) => n + s.orders.length, 0) + view.unsequenced.length;
  const done = view.completed.length;
  const total = pending + view.postponed.length + done;
  return (
    <div data-testid="delivery-view" data-round={view.round_id}>
      {/* The first screen fills the phone (less the header, and the update banner while there is one), so the actions sit in thumb reach. */}
      <div className={`flex flex-col ${total > 0 ? "min-h-[calc(100dvh-42px-var(--rw-banner,0px))] pb-6" : ""}`}>
        {notices}
        {next.kind === "none"
          ? <h1 className={`${title} mb-6 mt-8`} data-testid="no-deliveries">No route yet</h1>
          : <NextStop view={view} next={next} done={done} total={total} actions={actions} onDone={onDone} />}
        {total > 0 && <FullRoute view={view} next={next} done={done} total={total} actions={actions} />}
      </div>
      <div className="space-y-4">
        {rerouteSlot}
        <RouteCard view={view} />
      </div>
    </div>
  );
}

function NextStop({ view, next, done, total, actions, onDone }: {
  view: View; next: Exclude<NextDelivery, { kind: "none" }>; done: number; total: number; actions?: StatusActions; onDone?: () => void;
}) {
  if (next.kind === "done") {
    return (
      <section data-testid="next-customer" className="flex min-h-[calc(100dvh-66px-var(--rw-banner,0px))] flex-1 flex-col items-center justify-center text-center">
        <span aria-hidden="true" className="grid size-[112px] place-items-center rounded-full border-2 border-rw-teal bg-rw-checkwash">
          <svg viewBox="0 0 48 48" className="size-[68px]"><path d="M9 25 L20 36 L40 10" fill="none" stroke="#0f766e" strokeWidth="6" /></svg>
        </span>
        <h1 className={`${title} mt-8`}>Route complete</h1>
        <p className="mt-2 text-xl font-bold text-rw-muted" data-testid="delivered">{done} / {total} delivered</p>
        {onDone && <button type="button" className={`${blackPill} mt-10 h-14 w-full text-lg`} onClick={onDone}>Done</button>}
      </section>
    );
  }
  if (next.kind === "unsequenced") {
    return (
      <section data-testid="next-customer" className="mt-8">
        <h1 className={title} data-testid="next-empty">{next.count === 1 ? "1 order is" : `${next.count} orders are`} not in your route</h1>
        {actions?.failed && <Failed actions={actions} testId="next-failed" />}
        {view.reroute && next.planned && <a href="#reroute" className={`${ink} mt-6`}>Recalculate my route</a>}
      </section>
    );
  }

  const { item } = next;
  const returning = next.kind === "return";
  const stale = !returning && next.stale;
  const others = returning ? 0 : next.others;
  const at = returning ? item : view.sequence.find((s) => s.seq === next.stop) ?? item;   // a shared stop has its own validated pin
  const nav = directionsLink(at.location, at.location_issue);
  const call = telLink(item.contact);
  const busy = !!actions?.saving || !!actions?.blocked;
  const saving = actions?.saving?.id === item.id ? actions.saving.target : null;
  const phone = maskPhone(item.contact) ?? item.contact;
  return (
    <section aria-labelledby="stop-name" data-testid="next-customer" data-order={item.order_code} className="flex flex-1 flex-col">
      <p className="mt-8 text-[13px] font-extrabold uppercase tracking-[0.14em] text-rw-tealdark" data-testid="next-customer-label">
        {returning ? "Return stop" : `${stale ? "Next in saved order" : "Next stop"} · ${done + 1} of ${total}`}
      </p>
      <h1 id="stop-name" data-testid="next-name" className="mt-3 text-[38px] font-extrabold leading-[1.05] tracking-[-0.035em] [overflow-wrap:anywhere]">{item.customer_name}</h1>
      <p className="mt-4 text-xl font-extrabold [overflow-wrap:anywhere]">{item.product}</p>
      <p className="mt-1 text-[17px] text-rw-muted" data-testid="next-code">{item.order_code}</p>
      {phone && <p className="mt-1 text-base text-rw-muted">Phone {phone}</p>}
      {item.instructions && <p className="mt-3 text-[17px] font-bold [overflow-wrap:anywhere]" data-testid="next-instructions">{item.instructions}</p>}
      {others > 0 && <p className="mt-3 text-[17px] font-bold">{others} more {others === 1 ? "customer" : "customers"} at this stop</p>}
      {returning && <p className="mt-2"><StatusDot tone="amber">Postponed earlier</StatusDot></p>}
      {stale && <p className="mt-2" data-testid="next-stale"><StatusDot tone="amber">Route out of date</StatusDot></p>}
      {actions?.failed?.id === item.id && <Failed actions={actions} testId="next-failed" />}

      <div className="mt-auto pt-8">
        {actions?.confirming === item.id ? (
          <div data-testid="next-confirm">
            <p id="delivered-question" className="mb-3 text-center text-[17px] font-bold">Delivered? You cannot undo this.</p>
            {/* Cancel takes the place of Completed, so a double tap cannot confirm by accident. */}
            <button type="button" className={`${big} ${teal} min-h-[58px] w-full text-xl`} disabled={busy} aria-busy={saving !== null}
              onClick={() => actions.change(item, "Completed")}>{saving ? "Saving…" : "Yes, delivered"}</button>
            <button type="button" className={`${big} mt-3 w-full border-rw-ink bg-rw-paper text-rw-ink`} disabled={busy} autoFocus aria-describedby="delivered-question" onClick={() => actions.confirm(null)}>Cancel</button>
          </div>
        ) : (
          <>
            {nav.href
              ? <a href={nav.href} target="_blank" rel="noopener noreferrer" data-testid="next-navigate" className={ink}
                  aria-label={`Navigate to ${item.customer_name} in Google Maps`}>Navigate</a>
              : <p data-testid="next-navigate-unavailable"><StatusDot tone="red">Navigation unavailable: {nav.issue}</StatusDot></p>}
            <div className="mt-3 grid grid-cols-[0.72fr_1fr] gap-3">
              {call.href
                ? <a href={call.href} data-testid="next-call" className={`${big} border-rw-ink bg-rw-paper text-rw-ink`} aria-label={`Call ${item.customer_name}, next customer (${item.order_code})`}>Call</a>
                : <p className="col-span-2" data-testid="next-call-unavailable"><StatusDot tone="red">Calling unavailable: {call.issue}</StatusDot></p>}
              {actions && (
                <button type="button" data-testid="next-completed" className={`${big} ${teal} ${call.href ? "" : "col-span-2"}`} disabled={busy}
                  aria-label={`Completed, ${item.customer_name}`} onClick={() => actions.confirm(item.id)}>Completed</button>
              )}
            </div>
          </>
        )}
        {actions && (
          <button type="button" data-testid="next-unavailable" disabled={busy || returning} aria-busy={saving === "Postponed"}
            aria-label={`Customer unavailable: postpone ${item.order_code}`} onClick={() => actions.change(item, "Postponed")}
            className="mt-2 flex min-h-14 w-full items-center justify-center text-[17px] font-bold text-rw-muted disabled:opacity-40">
            {saving === "Postponed" ? "Saving…" : "Customer unavailable"}
          </button>
        )}
      </div>
    </section>
  );
}

function Failed({ actions, testId }: { actions: StatusActions; testId: string }) {
  if (!actions.failed) return null;
  return (
    <div role="alert" className="mt-3" data-testid={testId}>
      <StatusDot tone="red">{actions.failed.message}</StatusDot>
      <button type="button" className={`${outlinePill} mt-2`} disabled={!!actions.saving || actions.blocked} onClick={actions.retry}>Retry: mark {actions.failed.target}</button>
    </div>
  );
}

/** Every order of the round in one folded list. A row opens to that order's details and actions. */
function FullRoute({ view, next, done, total, actions }: { view: View; next: NextDelivery; done: number; total: number; actions?: StatusActions }) {
  const stale = !!view.plan?.out_of_date;
  return (
    <details className="mt-5" data-testid="full-route" open={next.kind === "unsequenced"}>
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="flex min-h-11 items-end justify-between"><span className="text-[17px] font-extrabold">Full route</span><span className="text-base font-bold text-rw-muted">{done} / {total} done</span></span>
        <Track className="mt-1.5 h-2.5" fill="bg-rw-ink" value={done} max={total} label="Stops completed" />
      </summary>
      <div className="mt-3 divide-y divide-rw-divider">
        {done > 0 && <Rows id="completed" title="Completed" count={done}>{view.completed.map((o) => <OrderRow key={o.id} item={o} />)}</Rows>}
        <Rows id="sequence" title={stale ? "Pending deliveries — saved order (out of date)" : "Pending deliveries in route order"}
          count={view.sequence.reduce((n, s) => n + s.orders.length, 0)}>
          {view.sequence.map((stop, i) => <StopRow key={stop.seq} stop={stop} first={i === 0} stale={stale} actions={actions} />)}
        </Rows>
        {view.unsequenced.length > 0 && (
          <Rows id="unsequenced" title="Pending, not in the saved route" count={view.unsequenced.length}>
            {view.unsequenced.map((o) => <OrderRow key={o.id} item={o} actions={actions} unplaced />)}
          </Rows>
        )}
        {view.postponed.length > 0 && (
          <Rows id="postponed" title="Postponed" count={view.postponed.length}>{view.postponed.map((o) => <OrderRow key={o.id} item={o} actions={actions} />)}</Rows>
        )}
      </div>
    </details>
  );
}

function Rows({ id, title: name, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} data-testid={id}>
      <h2 id={`${id}-title`} className="sr-only">{name} <span>({count})</span></h2>
      <ol className="divide-y divide-rw-divider">{children}</ol>
    </section>
  );
}

const seqText = "w-6 shrink-0 font-bold text-rw-muted";
const NextDot = ({ stale }: { stale: boolean }) => <span data-testid="next-badge"><StatusDot tone="blue">{stale ? "Next in saved order" : "Next"}</StatusDot></span>;

/** One saved stop. A stop shared by several customers (the admin's confirmed grouping) has ONE Navigate, to the server's validated
 * location; every customer keeps their own row, contact and status. */
function StopRow({ stop, first, stale, actions }: { stop: View["sequence"][number]; first: boolean; stale: boolean; actions?: StatusActions }) {
  const nav = directionsLink(stop.location, stop.location_issue);
  const data = { "data-testid": "rider-stop", "data-stop": stop.seq, "data-customers": stop.orders.length, "data-shared": stop.shared };
  if (stop.orders.length === 1) {
    return <li {...data}><ol><OrderRow item={stop.orders[0]} stop={stop.seq} next={first} stale={stale} actions={actions} nav={nav} sharedNote={stop.shared} /></ol></li>;
  }
  return (
    <li {...data}>
      <div className="flex min-h-12 items-center gap-3 py-2 text-[17px]">
        <span className={seqText} data-testid="stop-number"><span className="sr-only">Stop </span>{stop.seq}</span>
        <span className="min-w-0 flex-1 font-bold" data-testid="stop-customers">{stop.orders.length} customers at this location</span>
        {first && <NextDot stale={stale} />}
      </div>
      <div className="pb-2 pl-9">
        {nav.href
          ? <a href={nav.href} target="_blank" rel="noopener noreferrer" className={outlinePill} data-testid="navigate-link"
              aria-label={`Navigate to stop ${stop.seq} (${stop.orders.length} customers) in Google Maps`}>Navigate</a>
          : <p data-testid="navigate-unavailable"><StatusDot tone="red">Navigation unavailable: {nav.issue}</StatusDot></p>}
        <ol className="mt-2 divide-y divide-rw-divider">
          {stop.orders.map((o, k) => <OrderRow key={o.id} item={o} inStop nextCustomer={first && k === 0} actions={actions} />)}
        </ol>
      </div>
    </li>
  );
}

function OrderRow({ item, stop, next = false, stale = false, actions, nav: stopNav, inStop = false, nextCustomer = false, sharedNote = false, unplaced = false }: {
  item: DeliveryItem; stop?: number; next?: boolean; stale?: boolean; actions?: StatusActions;
  nav?: ReturnType<typeof directionsLink>;   // the stop's Navigate link (a one-customer stop); otherwise the order's own pin
  inStop?: boolean;                          // a customer inside a multi-customer stop: the stop carries Navigate and the number
  nextCustomer?: boolean;                    // the customer the first screen shows (priority customers lead a group)
  sharedNote?: boolean;                      // a shared location whose other customers are not Pending now
  unplaced?: boolean;                        // Pending, but without a position in the saved route
}) {
  const call = telLink(item.contact);
  const nav = stopNav ?? directionsLink(item.location, item.location_issue);
  const done = item.status === "Completed";
  return (
    <li data-testid="rider-order" data-order={item.order_code} data-status={item.status}>
      <details className="group">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 py-2 text-[17px] [&::-webkit-details-marker]:hidden">
          {!inStop && <span className={seqText}>{stop !== undefined && <span data-testid="stop-number"><span className="sr-only">Stop </span>{stop}</span>}</span>}
          <span className={`min-w-0 flex-1 truncate group-open:whitespace-normal ${next || nextCustomer ? "font-extrabold" : "font-bold"}`} data-testid="customer">{item.customer_name}</span>
          {done ? <StatusDot tone="green">Completed</StatusDot>
            : item.status === "Postponed" ? <StatusDot tone="amber">Postponed</StatusDot>
            : next ? <NextDot stale={stale} />
            : nextCustomer ? <span data-testid="next-customer-badge"><StatusDot tone="blue">Next</StatusDot></span>
            : unplaced ? <StatusDot tone="amber">Not in route</StatusDot>
            : <span className="sr-only">Pending</span>}
        </summary>
        <div className={`space-y-1 pb-4 text-base text-rw-muted [overflow-wrap:anywhere] ${inStop ? "" : "pl-9"}`}>
          <p className="font-extrabold text-rw-ink" data-testid="product">{item.product}</p>
          <p data-testid="order-code">{item.order_code}</p>
          <p data-testid="contact">Contact: {item.contact || "—"}</p>
          {item.instructions && <p data-testid="instructions">Delivery instructions: {item.instructions}</p>}
          {sharedNote && <p data-testid="shared-note">Shared location: your other customers here are not Pending now</p>}
          {!done && (
            <div className="grid grid-cols-2 gap-2 pt-2">
              {!inStop && (nav.href
                ? <a href={nav.href} target="_blank" rel="noopener noreferrer" className={outlinePill} data-testid="navigate-link"
                    aria-label={`Navigate to ${item.customer_name} (${item.order_code}) in Google Maps`}>Navigate</a>
                : <p className="col-span-2" data-testid="navigate-unavailable"><StatusDot tone="red">Navigation unavailable: {nav.issue}</StatusDot></p>)}
              {call.href
                ? <a href={call.href} className={`${outlinePill} ${inStop ? "col-span-2" : ""}`} data-testid="call-link" aria-label={`Call ${item.customer_name} (${item.order_code})`}>Call</a>
                : <p className="col-span-2" data-testid="call-unavailable"><StatusDot tone="red">Calling unavailable: {call.issue}</StatusDot></p>}
            </div>
          )}
          {!done && actions && <StatusControls item={item} actions={actions} />}
        </div>
      </details>
    </li>
  );
}

const TARGETS: Record<"Pending" | "Postponed", { target: Status; label: string; style: string }[]> = {
  Pending: [{ target: "Completed", label: "Completed", style: "border-rw-tealdark/40 bg-rw-teal" }, { target: "Postponed", label: "Postpone", style: "" }],
  Postponed: [{ target: "Pending", label: "Return to Pending", style: "col-span-2" }],
};

/** The status actions of one Pending or Postponed order. Completed needs a second tap, because a rider cannot reopen it. */
function StatusControls({ item, actions }: { item: DeliveryItem; actions: StatusActions }) {
  const busy = actions.saving !== null || !!actions.blocked;
  const mine = actions.saving?.id === item.id;
  if (item.status === "Completed") return null;
  if (actions.confirming === item.id && item.status === "Pending") {
    return (
      <div className="pt-2" data-testid="confirm-delivered">
        <p className="font-bold text-rw-ink">Delivered? You cannot undo this.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className={`${outlinePill} border-rw-tealdark/40 bg-rw-teal`} disabled={busy} aria-busy={mine}
            onClick={() => actions.change(item, "Completed")}>{mine ? "Saving…" : "Yes, delivered"}</button>
          <button type="button" className={outlinePill} disabled={busy} onClick={() => actions.confirm(null)}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div className="pt-1" data-testid="status-actions">
      <div className="grid grid-cols-2 gap-2">
        {TARGETS[item.status].map((t) => {
          const saving = mine && actions.saving?.target === t.target;
          return (
            <button key={t.target} type="button" className={`${outlinePill} ${t.style}`} disabled={busy} aria-busy={saving} aria-label={`${t.label}: ${item.order_code}`}
              onClick={() => (t.target === "Completed" ? actions.confirm(item.id) : actions.change(item, t.target))}>{saving ? "Saving…" : t.label}</button>
          );
        })}
      </div>
      {actions.failed?.id === item.id && <Failed actions={actions} testId="status-failed" />}
    </div>
  );
}
