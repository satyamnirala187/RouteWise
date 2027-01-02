import { useEffect, useState } from "react";
import { api, type LiveRound } from "../api";
import DeliveryPhoto from "../components/DeliveryPhoto";
import { useErrorHandler, useRounds } from "../useRounds";
import { Card, cardTitle, PageHeader, quietButton, StatusDot, Track, type Tone } from "../ui/primitives";

export const REFRESH_MS = 30_000;
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });

function attentionLine(a: LiveRound["attention"][number]): { tone: Tone; text: string } {
  switch (a.code) {
    case "stale_route": return { tone: "amber", text: "Saved routes are out of date" };
    case "run_failed": return { tone: "red", text: "Last planning run failed" };
    case "endpoint_outdated": return { tone: "amber", text: `${a.rider} end point is outdated` };
    case "postponed": return { tone: "amber", text: `${a.rider ?? "No rider"}: ${a.count} postponed` };
  }
}

function Stat({ name, value }: { name: string; value: string }) {
  return (
    <div className="rounded-[15px] border-2 border-rw-ink bg-rw-sidebar px-3 py-3 md:px-[18px] md:py-4">
      <p className="text-[13px] font-bold uppercase tracking-[0.04em] text-rw-muted">{name}</p>
      <p className="mt-2 text-[28px] font-extrabold leading-none tracking-[-0.03em] md:mt-3 md:text-[34px]">{value}</p>
    </div>
  );
}

/** One round's progress. Polls while the tab is visible; a failed refresh keeps the last good numbers (in memory only) and says so. */
export default function LivePage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const handle = useErrorHandler(onUnauthorized, setError, "Could not load Live.");
  const { rounds, roundId, select } = useRounds(handle);
  const [data, setData] = useState<LiveRound | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!roundId) return;
    setError(null);
    let ac = new AbortController();
    const load = () => {
      ac.abort();
      ac = new AbortController();
      api<LiveRound>(`/api/admin/rounds/${roundId}/live`, { signal: ac.signal }).then((d) => { setData(d); setError(null); }).catch(handle);
    };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) load(); };   // catch up as soon as the tab is back
    document.addEventListener("visibilitychange", onVisible);
    return () => { ac.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [roundId, attempt, handle]);

  const shown = data && data.round.id === roundId ? data : null;   // never show another round's numbers while loading
  const label = rounds?.find((r) => r.id === roundId)?.label;
  const eyebrow = !label || label.startsWith("Today") ? "Today's round" : label;
  const complete = !!shown && shown.totals.orders > 0 && shown.totals.completed === shown.totals.orders;
  const lines = !shown ? [] : shown.attention.length ? shown.attention.map(attentionLine)
    : complete ? [{ tone: "green" as Tone, text: "Nothing stuck" }]
    : shown.riders.filter((r) => r.state === "delivering").map((r) => ({ tone: "blue" as Tone, text: `${r.name} ${r.done === 0 ? "waiting" : "delivering"}` }));

  return (
    <>
      <PageHeader eyebrow={eyebrow} title="Live round."
        subtitle={shown && error ? <StatusDot tone="amber">Offline · showing {clock(shown.generated_at)}</StatusDot>
          : shown ? `Updated ${clock(shown.generated_at)} · Auto-refresh on` : " "}
        action={rounds && rounds.length > 1 && (
          <select aria-label="Round" value={roundId ?? ""} onChange={(e) => select(e.target.value)}
            className="min-h-11 w-full rounded-full border-2 border-rw-ink bg-rw-card px-5 text-base font-bold text-rw-ink md:h-[45px] md:w-auto">
            {rounds.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        )} />
      {error && !shown && (
        <p role="alert" className="mt-4 flex flex-wrap items-center gap-2">
          <StatusDot tone="red">{error}</StatusDot>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`${quietButton} underline`}>Try again</button>
        </p>
      )}
      {rounds && rounds.length === 0 && <p className="mt-6 text-rw-muted">No rounds yet.</p>}
      {rounds && rounds.length > 0 && !shown && !error && <p role="status" className="mt-6 text-rw-muted">Loading…</p>}
      {shown && (
        <>
          <div className="mt-6 max-w-[800px] space-y-5">
            <div className="grid grid-cols-3 gap-2 md:gap-[19px]">
              <Stat name="Completed" value={`${shown.totals.completed} / ${shown.totals.orders}`} />
              <Stat name="Pending" value={String(shown.totals.pending)} />
              <Stat name="Attention" value={String(shown.attention.length)} />
            </div>
            <Track className="h-[15px]" value={shown.totals.completed} max={shown.totals.orders} label="Completed deliveries" />
            {shown.totals.not_delivered > 0 && <p><StatusDot tone="red">{shown.totals.not_delivered} not delivered</StatusDot></p>}
          </div>
          <div className="mt-7 grid gap-5 lg:grid-cols-[1.4fr_1fr] lg:gap-[27px]">
            <Card className="p-5" label="Riders">
              <h2 className={cardTitle}>Riders</h2>
              <ul className="mt-5 space-y-2.5" data-testid="live-riders">
                {shown.riders.map((r) => (
                  <li key={r.id}>
                    <p className="flex items-baseline justify-between"><span className="text-[21px] font-extrabold tracking-[-0.03em]">{r.name}</span><span className="text-xl font-extrabold">{r.done} / {r.total}</span></p>
                    <Track className="mt-1.5 h-2.5" fill="bg-rw-ink" value={r.done} max={r.total} label={`${r.name}: deliveries completed`} />
                    <p className="mt-1.5 flex items-baseline justify-between gap-3">
                      <StatusDot tone={r.state === "complete" ? "green" : "blue"}>
                        {r.state === "complete" ? "Route complete" : r.state === "idle" ? "No orders" : r.done === 0 ? "Waiting" : "Delivering"}
                      </StatusDot>
                      {(r.picked_up || r.state === "delivering") && <span className="text-[15px] text-rw-muted">{r.picked_up ? `Picked up ${r.picked_up}` : "Not picked up"}</span>}
                    </p>
                  </li>
                ))}
                {shown.riders.length === 0 && <li className="text-rw-muted">No riders in this round.</li>}
              </ul>
            </Card>
            <Card className="p-5" label="Needs attention">
              <h2 className={cardTitle}>Needs attention</h2>
              <ul className="mt-4 space-y-2" data-testid="attention">
                {lines.map((l) => <li key={l.text}><StatusDot tone={l.tone} className="text-[17px]">{l.text}</StatusDot></li>)}
                {lines.length === 0 && <li className="text-rw-muted">Nothing stuck</li>}
              </ul>
              {complete && <p className="mt-4 text-[17px] text-rw-muted">All deliveries completed.</p>}
            </Card>
            {shown.photos.length > 0 && (
              <Card className="p-5 lg:col-span-2" label="Delivery photos">
                <h2 className={cardTitle}>Delivery photos</h2>
                <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="live-photos">
                  {shown.photos.map((p) => (
                    <li key={p.id}>
                      <p className="text-[17px] font-extrabold">{p.order_code} <span className="font-normal text-rw-muted">{p.rider}</span></p>
                      <DeliveryPhoto orderId={p.id} name={p.order_code} photo={p.photo} />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </>
      )}
    </>
  );
}
