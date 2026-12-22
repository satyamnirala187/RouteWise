// PROTOTYPE ONLY. Live answers one question: is anything stuck? Exceptions first, one progress line, then one line per rider.
// The real backend has no live view, last-heard time or auto-refresh yet; they are simulated here.
import { useEffect, useState } from "react";
import type { Ctx } from "./ctx";
import { liveSummary } from "./model";
import { Bar, clock, linkButton, More, PageHead, panel, secondaryButton, StatusDot } from "./parts";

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
      <div className="space-y-6">
        <PageHead title="Live"><p role="status" className="text-base text-slate-600">Nothing is out for delivery yet.</p></PageHead>
        <p><button type="button" className={secondaryButton} onClick={() => go("plan")}>Open plan</button></p>
      </div>
    );
  }
  const live = liveSummary(s);
  const n = live.exceptions.length;
  const done = s.orders.filter((o) => o.status === "Completed");
  return (
    <div className="space-y-6">
      <PageHead title="Live"><p role="status" className="text-base text-slate-600">{n ? `${n} thing${n > 1 ? "s" : ""} need${n > 1 ? "" : "s"} a look.` : "Nothing is stuck."}</p></PageHead>

      {s.stale ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusDot tone="warn">Server unreachable. Showing progress from {clock(s.lastUpdated)}.</StatusDot>
          <button type="button" className={secondaryButton} onClick={() => update((x) => ({ ...x, stale: false, lastUpdated: Date.now() }), "Connection restored.")}>Try again</button>
        </div>
      ) : (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-slate-500" data-testid="live-updated">
          <span role="status">Updated {clock(s.lastUpdated)}</span>
          <button type="button" className={linkButton} onClick={() => update((x) => ({ ...x, lastUpdated: Date.now() }), "Refreshed.")}>Refresh now</button>
          <button type="button" className={linkButton} aria-pressed={auto} onClick={() => setAuto((a) => !a)}>Auto-refresh {auto ? "on" : "off"}</button>
        </p>
      )}

      {n > 0 && (
        <ul aria-label="Exceptions" className={`${panel} [&>li]:px-4`} data-testid="exceptions">
          {live.exceptions.map((e) => <li key={e.id} className="py-3"><StatusDot tone={e.tone}>{e.text}</StatusDot></li>)}
        </ul>
      )}

      <section aria-label="Progress" className={panel}>
        <div className="space-y-2 px-4 py-3">
          <p className="text-sm"><b className="text-base font-semibold">{live.completed}</b> of {live.total} delivered · {live.pending} pending · {live.postponed} postponed</p>
          <Bar value={live.completed} max={live.total} label="Overall delivered" />
        </div>
        <ul aria-label="By rider" className="divide-y divide-slate-200">
          {live.riders.map((r) => (
            <li key={r.rider.id} className="space-y-1.5 px-4 py-3" data-testid="live-rider">
              <p className="flex items-baseline justify-between gap-3 text-sm"><span className="font-semibold">{r.rider.name}</span><span className="text-slate-600">{r.completed} of {r.total} delivered</span></p>
              <Bar value={r.completed} max={r.total} label={`${r.rider.name}: delivered`} />
            </li>
          ))}
        </ul>
      </section>

      <More summary={`Completed orders (${done.length})`}>
        <ul className="divide-y divide-slate-200" data-testid="completed-list">{done.map((o) => <li key={o.id} className="py-2 text-sm text-slate-600">{o.code} · {o.name} · {s.riders.find((r) => r.id === o.riderId)?.name}</li>)}</ul>
      </More>
    </div>
  );
}
