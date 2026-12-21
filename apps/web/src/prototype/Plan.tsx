// PROTOTYPE ONLY. Plan answers one question: is this plan safe to issue? Warnings first, then one line per rider that opens on demand.
// Generating, issuing and re-optimizing live in the top bar.
import type { Ctx } from "./ctx";
import { confirmSnap, planBlockers, SNAP_CONFIRM_M } from "./model";
import { More, ProtoNote } from "./parts";

export default function Plan({ s, update }: Ctx) {
  const st = s.plan.state;
  const open = s.plan.snaps.filter((x) => !x.confirmed);
  const blockers = planBlockers(s);
  const sentence = {
    none: blockers ? `Not ready to plan: ${blockers} thing${blockers > 1 ? "s" : ""} still need fixing.` : "Ready to plan. Generate the plan from the top bar.",
    ready: open.length ? `Plan ready, but ${open.length} pin${open.length > 1 ? "s" : ""} moved more than ${SNAP_CONFIRM_M} m and need${open.length > 1 ? "" : "s"} your confirmation before it can be issued.` : "Plan ready. Issue it from the top bar when you are happy with it.",
    issued: "Plan issued. Riders can see their routes.",
    out_of_date: `Plan out of date. ${s.plan.note ?? ""} Riders keep the route they were issued until you re-optimize.`,
  }[st];
  const riders = s.riders.filter((r) => r.inRound);
  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Plan</h1>
      <p role={st === "out_of_date" ? "alert" : "status"} className={`text-2xl font-semibold leading-snug ${st === "out_of_date" ? "text-red-800" : ""}`}>{sentence}</p>

      {st === "ready" && open.length > 0 && (
        <ul className="divide-y divide-slate-200 border-y border-amber-300" data-testid="snaps" aria-label="Pins to confirm">
          {open.map((x) => (
            <li key={x.orderCode} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1"><span className="block text-base font-medium text-amber-950">{x.orderCode} snapped {x.meters} m to the nearest road</span><span className="block text-slate-600">The rider may be sent to the wrong door. Check the pin, then confirm.</span></p>
              <button type="button" className="min-h-11 rounded-md px-4 font-semibold ring-1 ring-amber-600 hover:bg-amber-50" aria-label={`Confirm the ${x.meters} metre snap for ${x.orderCode}`}
                onClick={() => update((p) => confirmSnap(p, x.orderCode), `${x.orderCode} snap confirmed.`)}>Confirm</button>
            </li>
          ))}
        </ul>
      )}

      {st !== "none" && (
        <ul aria-label="Per rider" className="divide-y divide-slate-200 border-y border-slate-200">
          {riders.map((r) => {
            const p = s.plan.perRider[r.id] ?? { stops: 0, km: 0, minutes: 0 };
            const codes = s.orders.filter((o) => o.riderId === r.id && o.status === "Pending").map((o) => o.code);
            return (
              <li key={r.id} data-testid="rider-plan">
                <More summary={<span className="flex flex-1 flex-wrap items-baseline gap-x-3"><span className="font-semibold text-slate-900">{r.name}</span><span className="text-slate-600">{p.stops} stops · ≈ {p.minutes} min · {p.km} km</span></span>}>
                  <p className="text-slate-600">{r.vehicle === "bike" ? "Motorbike" : "Scooter"} · {p.stops} of {r.capacity} capacity{p.stops >= r.capacity ? " (full)" : ""} · traffic-free estimate</p>
                  <p className="mt-1 text-slate-600">Orders: {codes.join(", ") || "none"}</p>
                </More>
              </li>
            );
          })}
        </ul>
      )}
      <ProtoNote>Distances, times and snap distances use made-up numbers. "Issued" is a prototype step; today a saved plan is visible to riders at once.</ProtoNote>
    </div>
  );
}
