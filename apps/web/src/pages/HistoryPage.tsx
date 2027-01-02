import { useEffect, useState } from "react";
import { api, type AdminStatus, type HistoryDelivery, type HistoryDetail, type HistoryRound } from "../api";
import DeliveryPhoto from "../components/DeliveryPhoto";
import { useErrorHandler } from "../useRounds";
import { Card, cardTitle, PageHeader, quietButton, StatusDot, type Tone } from "../ui/primitives";

const TONE: Record<AdminStatus, Tone> = { Completed: "green", Postponed: "amber", Pending: "blue", "Not delivered": "red" };
const closed = (r: HistoryRound) => (r.not_delivered > 0 ? ` · ${r.not_delivered} not delivered` : "");
const qs = (q: string) => (q ? `?q=${encodeURIComponent(q)}` : "");

/** The last 15 rounds and their deliveries. Search matches customer, rider or date; the server does the filtering. */
export default function HistoryPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");   // q after a short pause, so typing does not ask the server for every letter
  const [rounds, setRounds] = useState<HistoryRound[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState<HistoryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const handle = useErrorHandler(onUnauthorized, setError, "Could not load History.");

  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const ac = new AbortController();
    setError(null);
    api<HistoryRound[]>(`/api/admin/history${qs(search)}`, { signal: ac.signal }).then(setRounds).catch(handle);
    return () => ac.abort();
  }, [search, attempt, handle]);

  const current = rounds?.find((r) => r.id === picked) ?? rounds?.[0] ?? null;
  const currentId = current?.id;
  useEffect(() => {
    if (!currentId) return setDetail(null);
    const ac = new AbortController();
    api<HistoryDetail>(`/api/admin/history/${currentId}/deliveries${qs(search)}`, { signal: ac.signal }).then(setDetail).catch(handle);
    return () => ac.abort();
  }, [currentId, search, attempt, handle]);
  const shown = detail && detail.round.id === currentId ? detail : null;   // never show another round's rows while loading

  return (
    <>
      <PageHeader eyebrow="Last 15 rounds" title="History." subtitle="Past rounds and deliveries"
        action={<input type="search" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, rider or date" aria-label="Search customer, rider or date"
          className="min-h-11 w-full rounded-full border-2 border-rw-ink bg-rw-card px-5 text-base text-rw-ink placeholder:text-rw-muted md:h-[45px] md:w-[307px]" />} />
      {error && (
        <p role="alert" className="mt-4 flex flex-wrap items-center gap-2">
          <StatusDot tone="red">{error}</StatusDot>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`${quietButton} underline`}>Try again</button>
        </p>
      )}
      {rounds === null ? (!error && <p role="status" className="mt-6 text-rw-muted">Loading…</p>) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-[27px]">
          <Card className="p-5" label="Rounds">
            <h2 className={cardTitle}>Rounds</h2>
            <ul className="mt-3 max-h-[340px] space-y-1 overflow-y-auto pr-1 lg:max-h-[330px]" data-testid="rounds">
              {rounds.map((r) => {
                const on = current?.id === r.id;
                return (
                  <li key={r.id}>
                    <button type="button" aria-pressed={on} onClick={() => setPicked(r.id)}
                      className={`block min-h-11 w-full rounded-[14px] border-2 px-3.5 py-2.5 text-left ${on ? "border-rw-teal bg-rw-sidebar" : "border-transparent"}`}>
                      <span className="block text-[17px] font-extrabold tracking-[-0.02em]">{r.label}</span>
                      <span className="block text-[15px] text-rw-muted">{r.orders} orders · {r.completed} completed{closed(r)}</span>
                    </button>
                  </li>
                );
              })}
              {rounds.length === 0 && <li className="px-3.5 py-2.5 text-[15px] text-rw-muted">{search ? "No rounds match." : "No rounds yet."}</li>}
            </ul>
          </Card>
          <Card className="p-5" label="Deliveries">
            {!current ? <p className="text-[15px] text-rw-muted">{search ? "No deliveries match." : "No deliveries yet."}</p> : (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={cardTitle}>{current.label}</h2>
                  <StatusDot tone={current.completed === current.orders ? "green" : "amber"}>{current.completed} / {current.orders} completed{closed(current)}</StatusDot>
                </div>
                {shown ? <Deliveries detail={shown} /> : !error && <p role="status" className="mt-3 text-rw-muted">Loading…</p>}
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function Deliveries({ detail }: { detail: HistoryDetail }) {
  const row = (d: HistoryDelivery) => (
    <tr key={d.id} className="border-b border-rw-divider max-md:grid max-md:grid-cols-[auto_1fr_auto] max-md:gap-x-3 max-md:py-2">
      <td className="py-3 pr-3 text-[17px] font-bold text-rw-muted max-md:p-0">{d.time ?? "—"}</td>
      <td className="py-3 pr-3 text-[17px] font-extrabold max-md:p-0">{d.customer}</td>
      <td className="py-3 pr-3 text-[15px] text-rw-muted max-md:col-start-2 max-md:row-start-2 max-md:p-0"><span className="sr-only md:hidden">Rider: </span>{d.rider ?? "—"}</td>
      <td className="py-3 text-base max-md:col-start-3 max-md:row-start-1 max-md:p-0"><StatusDot tone={TONE[d.status]}>{d.status}</StatusDot>{d.reason && <span className="block max-w-[260px] break-words text-[15px] text-rw-muted">{d.reason}</span>}</td>
      <td className="py-2 pl-4 max-md:col-span-3 max-md:p-0">{d.photo && <DeliveryPhoto orderId={d.id} name={d.customer} photo={d.photo} />}</td>
    </tr>
  );
  return (
    <>
      <table className="mt-3 w-full border-t border-rw-divider" data-testid="deliveries">
        <caption className="sr-only">Deliveries in {detail.round.label}</caption>
        <thead className="sr-only"><tr><th>Time</th><th>Customer</th><th>Rider</th><th>Status</th><th>Photo</th></tr></thead>
        <tbody>{detail.rows.map(row)}</tbody>
      </table>
      {detail.rows.length === 0 && <p className="mt-3 text-[15px] text-rw-muted">No deliveries match.</p>}
      {detail.truncated && <p className="mt-3 text-[15px] text-rw-muted">Showing the first {detail.rows.length} of {detail.round.orders}.</p>}
    </>
  );
}
