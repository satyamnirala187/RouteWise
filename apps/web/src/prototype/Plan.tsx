// PROTOTYPE ONLY. Plan: per-rider summaries, the pin-snap confirmation and the plan states. The top bar holds the one primary action.
import { card, secondaryButton } from "../components/ui";
import type { Ctx } from "./ctx";
import { confirmSnap, nextAction, planBlockers, SNAP_CONFIRM_M } from "./model";
import { Bar, Chip, ProtoNote } from "./parts";

export default function Plan({ s, update, go }: Ctx) {
  const next = nextAction(s);
  const st = s.plan.state;
  const riders = s.riders.filter((r) => r.inRound);
  const blockers = planBlockers(s);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Plan</h1>
      <section className={`${card} space-y-2`} aria-label="Plan state">
        {st === "none" && (<>
          <p className="flex items-center gap-2 font-semibold"><Chip>No plan yet</Chip></p>
          <p role="status" className="text-sm text-slate-700">{blockers ? `${blockers} item(s) still block planning.` : "Nothing blocks planning."} Next: {next.why}</p>
          {blockers > 0 && <button type="button" onClick={() => go(next.tab)} className={secondaryButton}>{next.label} →</button>}
        </>)}
        {st === "ready" && (<>
          <p className="flex items-center gap-2 font-semibold"><Chip tone="warn">Plan ready</Chip> Not issued to riders yet</p>
          <p role="status" className="text-sm text-slate-700">{s.plan.snaps.some((x) => !x.confirmed) ? "Confirm the pin snaps below, then issue the plan from the top bar." : "Every snap is confirmed. Issue the plan from the top bar."}</p>
          <ProtoNote>"Issued" is a prototype step. Today a saved plan is visible to riders immediately.</ProtoNote>
        </>)}
        {st === "issued" && (<>
          <p className="flex items-center gap-2 font-semibold"><Chip tone="ok">Plan issued</Chip> Riders can see their routes</p>
          <p role="status" className="text-sm text-slate-700">Open the Live tab to follow progress.</p>
        </>)}
        {st === "out_of_date" && (
          <div role="alert" className="space-y-1 rounded-lg bg-red-50 px-3 py-2 text-red-950 ring-1 ring-red-200">
            <p className="flex items-center gap-2 font-semibold"><Chip tone="bad">Plan out of date</Chip></p>
            <p className="text-sm">{s.plan.note} Riders keep the route they were issued until you re-optimize.</p>
            <p className="text-sm font-medium">Use Re-optimize routes in the top bar.</p>
          </div>
        )}
      </section>

      {st === "ready" && s.plan.snaps.length > 0 && (
        <section className={`${card} space-y-2`} aria-labelledby="snap-title">
          <h2 id="snap-title" className="text-lg font-semibold">Pins moved to the road <span className="font-normal text-slate-600">(over {SNAP_CONFIRM_M} m need you)</span></h2>
          <ul className="space-y-2" data-testid="snaps">
            {s.plan.snaps.map((x) => (
              <li key={x.orderCode} className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${x.confirmed ? "bg-emerald-50 ring-emerald-200" : "bg-amber-50 ring-amber-300"}`}>
                <span className="mr-auto"><b>{x.orderCode}</b> snapped <b>{x.meters} m</b> to the nearest road. {x.confirmed ? "Confirmed." : "The rider may be sent to the wrong door."}</span>
                {!x.confirmed && <button type="button" className={secondaryButton} aria-label={`Confirm the ${x.meters} metre snap for ${x.orderCode}`} onClick={() => update((p) => confirmSnap(p, x.orderCode), `${x.orderCode} snap confirmed.`)}>Confirm snap</button>}
              </li>
            ))}
          </ul>
          <ProtoNote>The routing engine does not report snap distance to the app today. These distances are made up.</ProtoNote>
        </section>
      )}

      {st !== "none" && (
        <section aria-labelledby="riders-plan-title" className="space-y-2">
          <h2 id="riders-plan-title" className="text-lg font-semibold">Per rider</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {riders.map((r) => {
              const p = s.plan.perRider[r.id] ?? { stops: 0, km: 0, minutes: 0 };
              const full = p.stops >= r.capacity;
              return (
                <li key={r.id} className={`${card} space-y-2`} data-testid="rider-plan">
                  <div className="flex items-center gap-2"><span className="mr-auto font-semibold">{r.name}</span><span className="text-sm text-slate-600">{r.vehicle === "bike" ? "Motorbike" : "Scooter"}</span></div>
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <div><dt className="text-slate-600">Stops</dt><dd className="text-lg font-semibold">{p.stops}</dd></div>
                    <div><dt className="text-slate-600">Distance</dt><dd className="text-lg font-semibold">{p.km} km</dd></div>
                    <div><dt className="text-slate-600">Time</dt><dd className="text-lg font-semibold">≈ {p.minutes} min</dd></div>
                  </dl>
                  <Bar value={p.stops} max={r.capacity} label={`${r.name}: capacity used`} tone={full ? "bg-amber-600" : "bg-brand-600"} />
                  <p className="text-xs text-slate-700">{p.stops} of {r.capacity} capacity{full ? " (full)" : ""} · traffic-free estimate</p>
                </li>
              );
            })}
          </ul>
          <ProtoNote>Distances and times use a made-up formula in this prototype; the real planner already reports road distance and time per rider.</ProtoNote>
        </section>
      )}
    </div>
  );
}
