import type { ReactNode } from "react";
import { KIND_LABEL, VEHICLE_LABEL, type AdminOrder, type OriginKind, type Plan } from "../api";
import { km, provenanceLabel, trafficFree } from "../planning";
import { StatusDot, type Tone } from "../ui/primitives";
import { destinationLabel } from "./ui";

// 4B: where a rider's own recalculation started (kinds only; never a position).
const ORIGIN_TEXT: Record<OriginKind, string> = {
  current_position: "their current position",
  last_completed_stop: "their last completed stop",
  configured_start: "their configured start",
};

const box = "rounded-[13px] border-2 border-rw-line p-3";
function Notice({ tone, title, testId, children }: { tone: Tone; title: string; testId: string; children?: ReactNode }) {
  return <div role="status" data-testid={testId} className={box}><StatusDot tone={tone}>{title}</StatusDot>{children && <div className="mt-1 text-rw-muted">{children}</div>}</div>;
}

/** One saved plan as a list (no map). `title` says whether this is the current plan
 * or a history version, so an older result is never mistaken for a new one. */
export default function PlanView({ plan, title, orders }: { plan: Plan; title: string; orders: Record<string, AdminOrder> }) {
  const s = plan.summary;
  const p = plan.provenance;
  const created = new Date(plan.created_at).toLocaleString();
  return (
    <section className="space-y-4" aria-label={title} data-testid="plan-view" data-version={plan.version}>
      <div>
        <h2 className="text-xl font-extrabold tracking-[-0.03em]">{title}</h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-rw-muted">
          <span>Version {plan.version} · <span className="capitalize">{plan.mode} mode</span> · saved {created}</span>
          <StatusDot tone={plan.is_current ? "green" : "amber"}>{plan.is_current ? "Current" : "Superseded"}</StatusDot>
        </p>
      </div>

      {plan.out_of_date && <Notice tone="amber" testId="out-of-date" title="Plan out of date">Riders keep their assignments until you optimize again.</Notice>}
      {plan.progress_since_plan && <Notice tone="blue" testId="progress-since-plan" title="Deliveries updated since this plan">The totals below are as planned, not what is left.</Notice>}
      {plan.is_current && plan.unplanned_pending?.length > 0 && (
        <Notice tone="amber" testId="unplanned-pending" title={`${plan.unplanned_pending.length} Pending order(s) are not in this plan's routes: ${plan.unplanned_pending.join(", ")}`}>
          Optimize again to place them.
        </Notice>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <p className={box}><span className="block text-sm text-rw-muted">Planned orders</span>
          <b className="text-xl font-extrabold">{s.planned_orders}</b>
          {(s.postponed_held > 0 || s.completed_held > 0) && <span className="block text-sm text-rw-muted">plus {s.postponed_held} Postponed and {s.completed_held} Completed kept with their rider</span>}
        </p>
        <p className={box}><span className="block text-sm text-rw-muted">Planned total road distance</span>
          <b className="text-xl font-extrabold" data-testid="total-distance">{km(s.total_road_distance_m)}</b></p>
        <p className={box}><span className="block text-sm text-rw-muted">Planned total riding time</span>
          <b className="text-xl font-extrabold">{trafficFree(s.total_road_duration_s)}</b></p>
      </div>

      <div className={`${box} text-sm`} data-testid="provenance">
        <p className="font-bold">{provenanceLabel(p)}</p>
        <p className="text-rw-muted">{plan.distance_label}</p>
        {p.solver_status && <p className="text-rw-muted">Solver: {p.solver_strategy ?? "OR-Tools"}, status {p.solver_status}.</p>}
        <p className="mt-1 text-xs text-rw-muted">{plan.attribution}</p>
      </div>

      {plan.warnings.length > 0 && (
        <Notice tone="amber" testId="plan-warnings" title="Warnings"><ul className="list-disc pl-5">{plan.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>
      )}
      {s.ownership_changes.length > 0 && (
        <Notice tone="blue" testId="ownership-changes" title="Orders that moved to another rider">
          <ul className="list-disc pl-5">{s.ownership_changes.map((c) => <li key={c.order_code}>{c.order_code}: {c.from_rider ?? "?"} → {c.to_rider ?? "?"}</li>)}</ul>
        </Notice>
      )}
      {((s.completed_without_owner?.length ?? 0) > 0 || (s.completed_owner_not_participating?.length ?? 0) > 0) && (
        <p className="text-sm text-rw-muted">Completed orders kept as history without a route: {[...(s.completed_without_owner ?? []), ...(s.completed_owner_not_participating ?? [])].join(", ")}.</p>
      )}

      <ol className="grid gap-4 lg:grid-cols-2" aria-label="Routes">
        {plan.routes.map((r) => (
          <li key={r.rider_id} className={`${box} min-w-0 p-4`} data-testid="plan-route" data-rider={r.rider ?? ""}>
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 className="mr-auto min-w-0 break-words text-xl font-extrabold tracking-[-0.03em]">{r.rider ?? "Rider"}</h3>
              <span className="text-sm text-rw-muted">{VEHICLE_LABEL[r.vehicle]} · capacity {r.capacity}</span>
            </div>
            <p className="mt-1"><b data-testid="route-distance">{km(r.road_distance_m)}</b> · {trafficFree(r.road_duration_s)}</p>
            {r.rider_route?.awaiting_recalculation && (
              <p className="mt-1" data-testid="rider-awaiting-recalculation"><StatusDot tone="amber">Destination changed: route awaits recalculation</StatusDot></p>
            )}
            {r.rider_route?.revision && (
              <div className="mt-2 border-t-2 border-rw-divider pt-2 text-sm" data-testid="rider-revision">
                <p>
                  Recalculated by the rider at {new Date(r.rider_route.revision.created_at).toLocaleTimeString()} from {ORIGIN_TEXT[r.rider_route.revision.origin_kind]}
                  {r.rider_route.revision.origin_order_code ? ` (${r.rider_route.revision.origin_order_code})` : ""}.{" "}
                  Their current route has {r.rider_route.stops.length} {r.rider_route.stops.length === 1 ? "stop" : "stops"} and ends at{" "}
                  {r.rider_route.open_route ? "their last stop" : destinationLabel(r.rider_route.destination)}. Planned total for that revision:{" "}
                  {km(r.rider_route.road_distance_m)}, {trafficFree(r.rider_route.road_duration_s)}, not the distance left.
                </p>
                <ol className="mt-2 space-y-0.5" aria-label={`${r.rider ?? "Rider"}'s current route`}>
                  {r.rider_route.stops.map((stop) => (
                    <li key={stop.seq} className="flex gap-2" data-testid="rider-route-stop">
                      <span className="w-6 shrink-0 text-right font-mono text-rw-muted">{stop.seq}.</span>
                      <span className="min-w-0">{stop.orders.map((o) => (
                        <span key={o.id} className="block"><span className="font-mono text-xs text-rw-muted">{o.order_code}</span>{" "}
                          {orders[o.id] ? `${orders[o.id].customer_name} — ${orders[o.id].product}` : ""}</span>
                      ))}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-xs text-rw-muted">The list below is the plan as the optimizer saved it, before this rider's recalculation. The admin's plan is unchanged.</p>
              </div>
            )}
            <ol className="mt-3 space-y-1 text-sm">
              <li className="text-rw-muted" data-testid="route-start">Start: {KIND_LABEL[r.start]}</li>
              {r.stops.map((stop) => (
                <li key={stop.seq} className="flex gap-2" data-testid="route-stop">
                  <span className="w-6 shrink-0 text-right font-mono text-rw-muted">{stop.seq}.</span>
                  <span className="min-w-0">{stop.orders.map((o) => (
                    <span key={o.id} className="block">
                      <span className="font-mono text-xs text-rw-muted" data-testid="stop-order">{o.order_code}</span>{" "}
                      {orders[o.id] ? `${orders[o.id].customer_name} — ${orders[o.id].product}` : ""}
                    </span>
                  ))}</span>
                </li>
              ))}
              <li className="text-rw-muted" data-testid="route-end">
                End: {r.open_route ? "Last stop — the route ends at the final delivery (open route; no return leg counted)" : destinationLabel(r.destination)}
              </li>
            </ol>
            {r.stops.length === 0 && (
              <p className="mt-2 text-sm text-rw-muted" data-testid="idle-route">
                No Pending orders for this rider in this plan.
                {r.road_distance_m > 0 && " The distance shown is the road trip from their start to their destination."}
              </p>
            )}
            {(r.postponed.length > 0 || r.completed.length > 0) && (
              <p className="mt-2 text-xs text-rw-muted">
                Kept with this rider, not in the sequence:{" "}
                {[...r.postponed.map((o) => `${o.order_code} (Postponed)`), ...r.completed.map((o) => `${o.order_code} (Completed)`)].join(", ")}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
