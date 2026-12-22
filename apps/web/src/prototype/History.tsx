// PROTOTYPE ONLY. History: the last 15 rounds (HANDOVER.md 6.15). Selecting a round shows its deliveries; search filters by customer,
// rider or date without changing the layout. Older rounds exist in the data but are never listed.
import { useState } from "react";
import { listedRounds, searchRound } from "./model";
import { Card, cardTitle, PageHeader, StatusDot } from "./parts";

export default function History() {
  const rounds = listedRounds();
  const [q, setQ] = useState(""), [sel, setSel] = useState(rounds[0].id);
  const matches = rounds.map((r) => ({ r, rows: searchRound(r, q) })).filter((m) => m.rows);
  const cur = matches.find((m) => m.r.id === sel) ?? matches[0];
  return (
    <>
      <PageHeader eyebrow="Last 15 rounds" title="History." subtitle="Past rounds and deliveries"
        action={<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, rider or date" aria-label="Search customer, rider or date"
          className="min-h-11 w-full rounded-full border-2 border-rw-ink bg-rw-card px-5 text-base text-rw-ink placeholder:text-rw-muted md:h-[45px] md:w-[307px]" />} />
      <div className="mt-6 grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-[27px]">
        <Card className="p-5" label="Rounds">
          <h2 className={cardTitle}>Rounds</h2>
          <ul className="mt-3 max-h-[340px] space-y-1 overflow-y-auto pr-1 lg:max-h-[330px]" data-testid="rounds">
            {matches.map(({ r }) => {
              const on = cur?.r.id === r.id;
              return (
                <li key={r.id}>
                  <button type="button" aria-pressed={on} onClick={() => setSel(r.id)}
                    className={`block min-h-11 w-full rounded-[14px] border-2 px-3.5 py-2.5 text-left ${on ? "border-rw-teal bg-rw-sidebar" : "border-transparent"}`}>
                    <span className="block text-[17px] font-extrabold tracking-[-0.02em]">{r.name}</span>
                    <span className="block text-[15px] text-rw-muted">{r.orders} orders · {r.completed} completed</span>
                  </button>
                </li>
              );
            })}
            {matches.length === 0 && <li className="px-3.5 py-2.5 text-[15px] text-rw-muted">No rounds match.</li>}
          </ul>
        </Card>
        <Card className="p-5" label="Deliveries">
          {cur ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className={cardTitle}>{cur.r.name}</h2>
                <StatusDot tone={cur.r.completed === cur.r.orders ? "green" : "amber"}>{cur.r.completed} / {cur.r.orders} completed</StatusDot></div>
              <table className="mt-3 w-full border-t border-rw-divider" data-testid="deliveries">
                <caption className="sr-only">Deliveries in {cur.r.name}</caption>
                <thead className="sr-only"><tr><th>Time</th><th>Customer</th><th>Rider</th><th>Status</th></tr></thead>
                <tbody>{cur.rows!.map((d, i) => (
                  <tr key={i} className="border-b border-rw-divider max-md:grid max-md:grid-cols-[auto_1fr_auto] max-md:gap-x-3 max-md:py-2">
                    <td className="py-3 pr-3 text-[17px] font-bold text-rw-muted max-md:p-0">{d.time}</td>
                    <td className="py-3 pr-3 text-[17px] font-extrabold max-md:p-0">{d.name}</td>
                    <td className="py-3 pr-3 text-[15px] text-rw-muted max-md:col-start-2 max-md:row-start-2 max-md:p-0"><span className="sr-only md:hidden">Rider: </span>{d.rider}</td>
                    <td className="py-3 text-base max-md:col-start-3 max-md:row-start-1 max-md:p-0"><StatusDot tone="green">Completed</StatusDot></td>
                  </tr>))}</tbody>
              </table>
            </>
          ) : <p className="text-[15px] text-rw-muted">No deliveries match.</p>}
        </Card>
      </div>
    </>
  );
}
