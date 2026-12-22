// PROTOTYPE ONLY. Plan answers one question: is this plan safe to issue? Warnings first, then one line per rider that opens on demand.
// Generating, issuing and re-optimizing live in the top bar.
import type { Ctx } from "./ctx";
import { confirmSnap, planBlockers } from "./model";
import { More, PageHead, panel, secondaryButton, StatusDot } from "./parts";

export default function Plan({ s, update }: Ctx) {
  const st = s.plan.state;
  const open = s.plan.snaps.filter((x) => !x.confirmed);
  const blockers = planBlockers(s);
  const sentence = {
    none: blockers ? `Not ready: ${blockers} thing${blockers > 1 ? "s" : ""} to fix.` : "Ready to plan.",
    ready: open.length ? `${open.length} pin${open.length > 1 ? "s" : ""} to confirm before issuing.` : "Plan ready to issue.",
    issued: "Plan issued.",
    out_of_date: `Plan out of date. ${s.plan.note ?? ""}`,
  }[st];
  const riders = s.riders.filter((r) => r.inRound);
  return (
    <div className="space-y-6">
      <PageHead title="Plan"><p role={st === "out_of_date" ? "alert" : "status"} className={`text-base ${st === "out_of_date" ? "font-medium text-red-800" : "text-slate-600"}`}>{sentence}</p></PageHead>

      {st === "ready" && open.length > 0 && (
        <ul className={`${panel} [&>li]:px-4`} data-testid="snaps" aria-label="Pins to confirm">
          {open.map((x) => (
            <li key={x.orderCode} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1"><StatusDot tone="warn"><span className="font-semibold">{x.orderCode}</span> snapped {x.meters} m to the road</StatusDot></p>
              <button type="button" className={secondaryButton} aria-label={`Confirm the ${x.meters} metre snap for ${x.orderCode}`}
                onClick={() => update((p) => confirmSnap(p, x.orderCode), `${x.orderCode} snap confirmed.`)}>Confirm</button>
            </li>
          ))}
        </ul>
      )}

      {st !== "none" && (
        <ul aria-label="Per rider" className={panel}>
          {riders.map((r) => {
            const p = s.plan.perRider[r.id] ?? { stops: 0, km: 0, minutes: 0 };
            const codes = s.orders.filter((o) => o.riderId === r.id && o.status === "Pending").map((o) => o.code);
            return (
              <li key={r.id} data-testid="rider-plan">
                <More flat summary={<span className="flex flex-1 flex-wrap items-baseline justify-between gap-x-3"><span className="font-semibold text-slate-900">{r.name}</span><span className="font-normal text-slate-600">{p.stops} stops · ≈ {p.minutes} min · {p.km} km</span></span>}>
                  <p className="text-sm text-slate-600">{r.vehicle === "bike" ? "Motorbike" : "Scooter"} · {p.stops} of {r.capacity} capacity{p.stops >= r.capacity ? " (full)" : ""}</p>
                  <p className="mt-1 text-sm text-slate-600">Orders: {codes.join(", ") || "none"}</p>
                </More>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
