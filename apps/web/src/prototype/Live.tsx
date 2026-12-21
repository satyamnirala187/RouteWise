// PROTOTYPE ONLY. Live: exceptions first, then per-rider progress. The real backend has no live view or auto-refresh yet.
import { useEffect, useState } from "react";
import { card, secondaryButton } from "../components/ui";
import type { Ctx } from "./ctx";
import { liveSummary } from "./model";
import { Bar, Chip, clock, ProtoNote } from "./parts";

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
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Live</h1>
        <section className={`${card} space-y-2`}>
          <p role="status" className="font-semibold">Live progress starts once a plan is issued to riders.</p>
          <p className="text-sm text-slate-700">Nothing is out for delivery yet, so there is nothing to watch.</p>
          <button type="button" className={secondaryButton} onClick={() => go("plan")}>Open plan</button>
        </section>
      </div>
    );
  }
  const live = liveSummary(s);
  const done = live.total ? Math.round((live.completed / live.total) * 100) : 0;
  const tiles = [
    { label: "Pending", value: live.pending, cls: "" }, { label: "Postponed", value: live.postponed, cls: "" },
    { label: "Completed", value: live.completed, cls: "" }, { label: "Exceptions", value: live.exceptions.length, cls: live.exceptions.length ? "text-red-800" : "" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold">Live</h1>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Auto-refresh</label>
        <button type="button" className={secondaryButton} onClick={() => { update((x) => ({ ...x, lastUpdated: Date.now(), stale: false }), "Refreshed."); }}>Refresh now</button>
      </div>
      {s.stale ? (
        <div role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-300">
          <p className="font-semibold">Showing progress from {clock(s.lastUpdated)}. The server cannot be reached.</p>
          <p>These numbers may be out of date. Riders' updates are not lost; they appear after the connection returns.</p>
          <button type="button" className="mt-2 min-h-11 rounded-md bg-white px-3 font-semibold ring-1 ring-amber-600" onClick={() => update((x) => ({ ...x, stale: false, lastUpdated: Date.now() }), "Connection back. Showing current progress.")}>Try again</button>
        </div>
      ) : (
        <p role="status" className="text-sm text-slate-700" data-testid="live-updated">
          Updated {clock(s.lastUpdated)} · {auto ? `auto-refresh every ${AUTO_REFRESH_MS / 1000} s (simulated)` : "auto-refresh is off"}
        </p>
      )}
      <label className="flex min-h-11 w-fit items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="size-5" checked={s.stale} onChange={(e) => update((x) => ({ ...x, stale: e.target.checked }))} />
        Simulate server unreachable <Chip>prototype control</Chip>
      </label>

      <section className={card} aria-labelledby="exc-title">
        <h2 id="exc-title" className="mb-2 text-lg font-semibold">Exceptions <span className="font-normal text-slate-600">({live.exceptions.length})</span></h2>
        {live.exceptions.length === 0 ? <p className="text-sm text-slate-700">No exceptions. Nothing is postponed and every rider is reporting.</p> : (
          <ul className="space-y-2" data-testid="exceptions">
            {live.exceptions.map((e) => (
              <li key={e.id} className={`flex gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${e.tone === "bad" ? "bg-red-50 text-red-950 ring-red-200" : "bg-amber-50 text-amber-950 ring-amber-200"}`}>
                <Chip tone={e.tone}>{e.tone === "bad" ? "No contact" : "Postponed"}</Chip><span>{e.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="prog-title">
        <h2 id="prog-title" className="mb-2 text-lg font-semibold">Progress</h2>
        <div className="mb-3 space-y-1">
          <p className="text-sm"><b>{live.completed}</b> of {live.total} delivered ({done}%)</p>
          <Bar value={live.completed} max={live.total} label="Overall delivered" tone="bg-emerald-600" />
        </div>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Status counts">
          {tiles.map((t) => <li key={t.label} className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200"><p className="text-xs text-slate-600">{t.label}</p><p className={`text-xl font-semibold ${t.cls}`}>{t.value}</p></li>)}
        </ul>
      </section>

      <section className={card} aria-labelledby="riders-title">
        <h2 id="riders-title" className="mb-2 text-lg font-semibold">By rider</h2>
        <ul className="divide-y divide-slate-100">
          {live.riders.map((r) => (
            <li key={r.rider.id} className="space-y-1 py-3" data-testid="live-rider">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto font-semibold">{r.rider.name}</span>
                {r.idle && <Chip tone="bad">No contact {r.rider.lastSeenMin} min</Chip>}
                {r.postponed > 0 && <Chip tone="warn">{r.postponed} postponed</Chip>}
              </div>
              <Bar value={r.completed} max={r.total} label={`${r.rider.name}: delivered`} tone="bg-emerald-600" />
              <p className="text-sm text-slate-700">{r.completed} completed · {r.pending} pending · {r.postponed} postponed · last heard {r.rider.lastSeenMin} min ago</p>
            </li>
          ))}
        </ul>
        <div className="mt-2"><ProtoNote>Per-rider counts are derived from the order statuses the backend already has. Last-heard time, the exceptions rule and auto-refresh do not exist yet; they are simulated here.</ProtoNote></div>
      </section>
    </div>
  );
}
