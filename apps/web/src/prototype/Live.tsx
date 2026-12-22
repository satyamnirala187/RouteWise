// PROTOTYPE ONLY. Live answers one question: is anything stuck? (HANDOVER.md 6.13 and 6.14). Summary, one progress bar, riders,
// then Needs attention. The numbers come from the same state the rider screen changes. Auto-refresh is simulated.
import { useEffect, useState } from "react";
import { liveSummary, type Ctx } from "./model";
import { Card, cardTitle, PageHeader, StatusDot, Track } from "./parts";

export const REFRESH_MS = 30_000;

function Stat({ name, value }: { name: string; value: string }) {
  return (
    <div className="rounded-[15px] border-2 border-rw-ink bg-rw-sidebar px-3 py-3 md:px-[18px] md:py-4">
      <p className="text-[13px] font-bold uppercase tracking-[0.04em] text-rw-muted">{name}</p>
      <p className="mt-2 text-[28px] font-extrabold leading-none tracking-[-0.03em] md:mt-3 md:text-[34px]">{value}</p>
    </div>
  );
}

export default function Live({ s }: Ctx) {
  const [seenAt, setSeenAt] = useState(() => Date.now()), [, tick] = useState(0);
  useEffect(() => {
    if (s.stale) return;
    const t = setInterval(() => { setSeenAt(Date.now()); tick((n) => n + 1); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [s.stale]);
  const live = liveSummary(s);
  const updated = Date.now() - seenAt < 60_000 ? "just now" : new Date(seenAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <>
      <PageHeader eyebrow="Today's round" title="Live round."
        subtitle={s.stale ? <StatusDot tone="amber">Offline · showing {s.staleAt}</StatusDot> : `Updated ${updated} · Auto-refresh on`} />
      <div className="mt-6 max-w-[800px] space-y-5">
        <div className="grid grid-cols-3 gap-2 md:gap-[19px]">
          <Stat name="Completed" value={`${live.completed} / ${live.total}`} />
          <Stat name="Pending" value={String(live.pending)} />
          <Stat name="Attention" value={String(live.attention)} />
        </div>
        <Track className="h-[15px]" value={live.completed} max={live.total} label="Completed deliveries" />
      </div>
      <div className="mt-7 grid gap-5 lg:grid-cols-[1.4fr_1fr] lg:gap-[27px]">
        <Card className="p-5">
          <h2 className={cardTitle}>Riders</h2>
          <ul className="mt-5 space-y-2.5">
            {live.riders.map((r) => (
              <li key={r.name} data-testid="live-rider">
                <p className="flex items-baseline justify-between"><span className="text-[21px] font-extrabold tracking-[-0.03em]">{r.name}</span><span className="text-xl font-extrabold">{r.done} / {r.total}</span></p>
                <Track className="mt-1.5 h-2.5" fill="bg-rw-ink" value={r.done} max={r.total} label={`${r.name}: stops completed`} />
                <p className="mt-1.5"><StatusDot tone={r.tone}>{r.label}</StatusDot></p>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className={cardTitle}>Needs attention</h2>
          <ul className="mt-4 space-y-2" data-testid="attention">{live.lines.map((l) => <li key={l.text}><StatusDot tone={l.tone} className="text-[17px]">{l.text}</StatusDot></li>)}</ul>
          {live.detail && <p className="mt-4 text-[17px] text-rw-muted">{live.detail}</p>}
        </Card>
      </div>
    </>
  );
}
