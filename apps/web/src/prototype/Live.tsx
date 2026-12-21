// PROTOTYPE ONLY. Live answers one question: is anything stuck? Exceptions first, one progress line, then one line per rider.
// The real backend has no live view, last-heard time or auto-refresh yet; they are simulated here.
import { useEffect, useState } from "react";
import { secondaryButton } from "../components/ui";
import type { Ctx } from "./ctx";
import { liveSummary } from "./model";
import { Bar, clock, More, ProtoNote } from "./parts";

export const AUTO_REFRESH_MS = 30_000;

export default function Live({ s, update, go }: Ctx) {
  const [auto, setAuto] = useState(true);
  const issued = s.plan.state === "issued" || s.plan.state === "out_of_date";
  useEffect(() => {
    if (!auto || s.stale || !issued) return;
    const t = setInterval(() => update((x) => ({ ...x, lastUpdated: Date.now() })), AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [auto, s.stale, issued, update]);

  if (!issued) {
    return (
      <div className="space-y-8">
        <h1 className="text-xl font-semibold">Live</h1>
        <p role="status" className="text-2xl font-semibold leading-snug">Nothing is out for delivery yet.</p>
        <p className="text-slate-600">Live progress starts once a plan is issued. <button type="button" className="min-h-11 font-semibold text-brand-700 underline" onClick={() => go("plan")}>Open plan</button></p>
      </div>
    );
  }
  const live = liveSummary(s);
  const n = live.exceptions.length;
  const done = s.orders.filter((o) => o.status === "Completed");
  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Live</h1>
      <p role="status" className="text-2xl font-semibold leading-snug">{n ? `${n} thing${n > 1 ? "s" : ""} need${n > 1 ? "" : "s"} a look.` : "Nothing is stuck."}</p>

      {s.stale ? (
        <div role="alert" className="text-amber-950">
          <p className="font-medium">Showing progress from {clock(s.lastUpdated)}. The server cannot be reached, so these numbers may be out of date.</p>
          <button type="button" className={`${secondaryButton} mt-2`} onClick={() => update((x) => ({ ...x, stale: false, lastUpdated: Date.now() }), "Connection back. Showing current progress.")}>Try again</button>
        </div>
      ) : (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-slate-500" data-testid="live-updated">
          <span role="status">Updated {clock(s.lastUpdated)} · {auto ? `refreshes every ${AUTO_REFRESH_MS / 1000} s (simulated)` : "auto-refresh off"}</span>
          <button type="button" className="min-h-11 font-medium text-slate-700 underline" onClick={() => update((x) => ({ ...x, lastUpdated: Date.now() }), "Refreshed.")}>Refresh now</button>
          <button type="button" className="min-h-11 font-medium text-slate-700 underline" aria-pressed={auto} onClick={() => setAuto((a) => !a)}>{auto ? "Turn auto-refresh off" : "Turn auto-refresh on"}</button>
        </p>
      )}

      {n > 0 && (
        <ul aria-label="Exceptions" className="divide-y divide-slate-200 border-y border-slate-200" data-testid="exceptions">
          {live.exceptions.map((e) => <li key={e.id} className={`py-3 text-base ${e.tone === "bad" ? "font-medium text-red-800" : "text-amber-950"}`}>{e.text}</li>)}
        </ul>
      )}

      <section aria-label="Progress" className="space-y-2">
        <p className="text-base"><b>{live.completed}</b> of {live.total} delivered · {live.pending} pending · {live.postponed} postponed</p>
        <Bar value={live.completed} max={live.total} label="Overall delivered" />
      </section>

      <ul aria-label="By rider" className="divide-y divide-slate-200 border-y border-slate-200">
        {live.riders.map((r) => (
          <li key={r.rider.id} className="space-y-1.5 py-3" data-testid="live-rider">
            <p className="flex items-baseline justify-between gap-3"><span className="text-base font-medium">{r.rider.name}</span><span className="text-slate-600">{r.completed} of {r.total} delivered</span></p>
            <Bar value={r.completed} max={r.total} label={`${r.rider.name}: delivered`} />
          </li>
        ))}
      </ul>

      <More summary={`Completed orders (${done.length})`}>
        <ul className="divide-y divide-slate-200" data-testid="completed-list">{done.map((o) => <li key={o.id} className="py-2 text-slate-600">{o.code} · {o.name} · {s.riders.find((r) => r.id === o.riderId)?.name}</li>)}</ul>
      </More>
      <ProtoNote>Last-heard time, the exceptions rule and auto-refresh are simulated; progress counts come from order statuses the backend already has.</ProtoNote>
    </div>
  );
}
