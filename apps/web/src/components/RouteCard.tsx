import { KIND_LABEL, VEHICLE_LABEL, type DeliveryPlace, type DeliveryView as View } from "../api";
import { km, trafficFree } from "../planning";
import { awaitingText } from "../reroute";

function placeText(p: DeliveryPlace | null | undefined, own = false): string {
  if (!p) return "Not chosen yet";
  if (p.kind === "home" || p.kind === "custom") return own ? `${KIND_LABEL[p.kind]} (your saved location)` : KIND_LABEL[p.kind];
  if (p.kind === "last_stop") return "Last stop — the route ends at your final delivery";
  return p.label && p.label !== KIND_LABEL[p.kind] ? `${KIND_LABEL[p.kind]} — ${p.label}` : KIND_LABEL[p.kind];
}

/** The rider's route-plan summary. Its design stays as the owner accepted it in Phase 3; it reads the rider's EFFECTIVE route (4D). */
export default function RouteCard({ view }: { view: View }) {
  const { plan, setup } = view;
  const route = plan?.route ?? null;                // the admin plan's route, as saved
  const effective = plan?.rider_route ?? null;      // 4B: the rider's own current route (their latest recalculation, else the plan's)
  const revision = effective?.revision ?? null;
  const awaiting = awaitingText(view);
  const ownSetupChanged = !!setup && setup.confirmation !== "confirmed";
  // Without a recalculation the saved route started and ended where the admin's plan did; with one it starts at the
  // chosen origin, so only the destination can be compared (and a destination change shows as `awaiting` below).
  const endsDiffer = !!route && !!setup && !revision && (route.start.kind !== setup.start.kind || route.destination.kind !== setup.destination?.kind);

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200" aria-labelledby="plan-status-title" data-testid="plan-status">
      <h3 id="plan-status-title" className="text-lg font-semibold">Route</h3>
      {!plan ? (
        <p className="mt-1 text-sm text-slate-700" data-testid="no-plan">
          No route has been planned for this round yet. Your admin plans it after every rider has confirmed their setup.
        </p>
      ) : (
        <div className="mt-1 space-y-2 text-sm">
          <p data-testid="plan-version">
            <span className="font-semibold">Plan version {plan.version}</span>{" "}
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">Current</span>{" "}
            <span className="text-slate-600">saved {new Date(plan.created_at).toLocaleString()}</span>
          </p>
          {plan.superseded_versions > 0 && (
            <p className="text-slate-600">
              It replaces {plan.superseded_versions === 1 ? "version 1" : `versions 1–${plan.version - 1}`}, which {plan.superseded_versions === 1 ? "is" : "are"} superseded and not used.
            </p>
          )}
          {plan.out_of_date && (
            <div role="alert" data-testid="plan-out-of-date" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950 ring-1 ring-amber-300">
              <p className="font-semibold">This route is out of date.</p>
              <p>Something changed after it was planned (for example a destination, capacity or order). The order shown is the saved order from version {plan.version}; it has not been re-optimized.</p>
              <p className="mt-1 font-medium">
                {ownSetupChanged ? "Confirm your setup above, then ask your admin to optimize the round again." : "Ask your admin to optimize the round again."}
              </p>
            </div>
          )}
          {plan.progress_since_plan && !plan.out_of_date && (
            <p className="text-slate-600" data-testid="progress-since-plan">
              Deliveries have been updated since this plan was saved. The remaining stops keep their saved order.
            </p>
          )}
          {revision && effective && (
            <p className="text-slate-700" data-testid="route-revision">
              <span className="font-semibold">Your route: revision {revision.number}</span>, recalculated at {new Date(revision.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} from{" "}
              {effective.origin_label ?? "your chosen starting point"}. The plan version above is the admin's; your revision is the order shown above.
            </p>
          )}
          {awaiting && (
            <p role="status" data-testid="route-awaiting" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950 ring-1 ring-amber-300">
              {awaiting} Until then, the stops and distance shown are for the saved route.
            </p>
          )}
          {!route && <p className="text-slate-700" data-testid="no-route">The current plan has no route for you.</p>}
        </div>
      )}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="route-ends">
        <dt className="font-medium text-slate-600">Start</dt>
        <dd>{setup ? placeText(setup.start) : route ? placeText(route.start) : "—"}</dd>
        <dt className="font-medium text-slate-600">Destination</dt>
        <dd>{setup ? placeText(setup.destination, true) : route ? placeText(route.destination, true) : "—"}</dd>
        {(setup || route) && <><dt className="font-medium text-slate-600">Vehicle</dt><dd>{VEHICLE_LABEL[(setup ?? route)!.vehicle]}</dd></>}
      </dl>
      {endsDiffer && route && (
        <p className="mt-2 text-sm text-amber-900" data-testid="planned-ends">
          The saved route was planned from {placeText(route.start)} to {placeText(route.destination, true)}.
        </p>
      )}
      {!setup && (
        <p className="mt-2 text-sm text-slate-600">You are no longer part of this round's setup; the orders you still hold are listed above.</p>
      )}
      {(effective ?? route) && (
        <p className="mt-2 text-sm text-slate-700" data-testid="route-distance">
          {revision
            ? `Planned road distance for revision ${revision.number} of your route`
            : "Planned road distance for the whole saved route"}{" "}
          {km((effective ?? route)!.road_distance_m)}, {trafficFree((effective ?? route)!.road_duration_s)}
          {plan!.out_of_date ? " — for the saved, out-of-date order" : ""}.
          {revision
            ? " This is the total planned for that revision when it was saved, not the distance left."
            : " This is the plan, not the distance left."}
        </p>
      )}
    </section>
  );
}
