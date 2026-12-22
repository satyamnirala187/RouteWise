// PROTOTYPE ONLY. Prepare = Orders + Riders + Plan on one page (HANDOVER.md 6.2 to 6.7). The header carries the one primary action;
// the table is replaced by route cards once a plan exists; the Riders and Plan rail never moves.
import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { FILE, flowCards, importOrders, issuePlan, makePlan, primary, RIDERS, ROUTE_STATS, routeOf, savePin, subtitle, type Ctx, type Order } from "./model";
import { blackPill, Card, cardTitle, PageHeader, primaryButton, Sheet, StatusDot, Track } from "./parts";

const label = "text-[13px] font-bold uppercase tracking-[0.04em] text-rw-muted";

function Flow({ rule, name, value }: { rule: "teal" | "blue" | "yellow"; name: string; value: string }) {
  const bar = { teal: "bg-rw-teal", blue: "bg-rw-blue", yellow: "bg-rw-yellow" }[rule];
  return (
    <div className="relative rounded-[15px] border-2 border-rw-ink bg-rw-sidebar px-4 pb-[9px] pt-[15px]">
      <span aria-hidden="true" className={`absolute -top-0.5 left-3 right-3 h-1.5 ${bar}`} />
      <p className={`${label} leading-none`}>{name}</p>
      <p className="mt-2 text-[19px] font-extrabold leading-none tracking-[-0.03em]">{value}</p>
    </div>
  );
}

export default function Prepare({ s, update }: Ctx) {
  const go = useNavigate(), search = useLocation().search;
  const [importing, setImporting] = useState(false);
  const [fixing, setFixing] = useState<Order | null>(null);
  const [note, setNote] = useState("");
  const act = primary(s), fc = flowCards(s);
  const assigned = s.orders.filter((o) => o.rider).length;
  const run = () => {
    if (act.kind === "import") setImporting(true);
    else if (act.kind === "fix") setFixing(s.orders.find((o) => o.pin === "fix") ?? null);
    else if (act.kind === "make") { update(makePlan); setNote("Plan ready"); }
    else if (act.kind === "issue") { update(issuePlan); setNote("Routes issued"); }
    else go({ pathname: "/prototype/live", search });
  };
  return (
    <>
      <PageHeader eyebrow="Today's round" title="Prepare the round." subtitle={subtitle(s)}
        action={<button type="button" className={`${primaryButton} w-full md:w-auto`} onClick={run} data-testid="primary-action">{act.label}</button>} />
      <p role="status" className="sr-only">{note}</p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_293px] lg:gap-[33px]">
        <div className="min-w-0 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3 sm:gap-4" role="group" aria-label="Round summary">
            <Flow rule="yellow" name="Orders" value={fc.orders} />
            <Flow rule="teal" name="Riders" value={fc.riders} />
            <Flow rule="blue" name="Plan" value={fc.plan} />
          </div>
          {s.orders.length === 0 ? <Empty onImport={() => setImporting(true)} /> : s.plan === "none" ? <OrdersTable orders={s.orders} onFix={setFixing} /> : <Routes s={s} />}
        </div>

        <aside className="space-y-4 lg:mt-3" aria-label="Riders and plan">
          <Card className="p-5">
            <h2 className={cardTitle}>Riders</h2>
            <ul className="mt-3 space-y-3">
              {RIDERS.map((r) => (
                <li key={r.name} className="flex items-center gap-3">
                  <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-full border border-rw-line bg-rw-deep text-sm font-extrabold">{r.name[0]}</span>
                  <span className="min-w-0 flex-1"><span className="block text-[17px] font-extrabold leading-tight">{r.name}</span><span className="block text-sm text-rw-muted">{r.where} · confirmed</span></span>
                  <StatusDot tone="green">Ready</StatusDot>
                </li>
              ))}
            </ul>
          </Card>
          <Card rule="blue" className="p-5 pt-6">
            <h2 className={cardTitle}>Plan</h2>
            <p className="mt-3 flex items-baseline justify-between"><span className="text-[17px] text-rw-muted">Assigned</span><span className="text-xl font-extrabold">{assigned} / {s.orders.length}</span></p>
            <Track className="mt-3 h-3" value={assigned} max={s.orders.length} label="Orders assigned to riders" />
            <p className="mt-3"><StatusDot tone={s.plan === "issued" ? "green" : "blue"}>{s.plan === "none" ? "Waiting" : s.plan === "ready" ? "Ready" : "Issued"}</StatusDot></p>
          </Card>
        </aside>
      </div>

      <Sheet open={importing} onClose={() => setImporting(false)} title={FILE.name} variant="sheet">
        <p className="mt-1 text-lg text-rw-muted">{FILE.rows.length} rows found</p>
        <table className="mt-4 w-full text-left">
          <caption className="sr-only">Rows in {FILE.name}</caption>
          <thead className="sr-only"><tr><th>Customer</th><th>Area</th></tr></thead>
          <tbody>{FILE.rows.map((r) => <tr key={r.name} className="border-b border-rw-divider"><td className="py-1 pr-3 text-base font-extrabold">{r.name}</td><td className="py-1 text-base text-rw-muted">{r.area}</td></tr>)}</tbody>
        </table>
        <div className="mt-5 flex justify-end"><button type="button" className={blackPill} onClick={() => { update(importOrders); setImporting(false); setNote("Orders imported"); }}>Import {FILE.rows.length}</button></div>
      </Sheet>
      <PinDrawer order={fixing} onClose={() => setFixing(null)} onSave={(id) => { update((x) => savePin(x, id)); setFixing(null); setNote("Pin saved"); }} />
    </>
  );
}

function Empty({ onImport }: { onImport: () => void }) {
  return (
    <Card className="grid min-h-[300px] place-items-center p-8 text-center">
      <div>
        <h2 className="text-2xl font-extrabold tracking-[-0.03em]">No round yet</h2>
        <p className="mt-2 text-base text-rw-muted">Import today's customers to begin.</p>
        <button type="button" className={`${blackPill} mt-6`} onClick={onImport}>Import orders</button>
      </div>
    </Card>
  );
}

function OrdersTable({ orders, onFix }: { orders: Order[]; onFix: (o: Order) => void }) {
  const th = `${label} px-3 pb-2 text-left`;
  return (
    <Card className="px-5 pb-3 pt-4">
      <div className="flex items-baseline justify-between px-1"><h2 className={cardTitle}>Orders</h2><p className="text-[15px] font-bold text-rw-muted">{orders.length} customers</p></div>
      <table className="mt-1.5 w-full border-separate border-spacing-0 max-md:block">
        <thead className="max-md:sr-only"><tr><th className={`${th} w-[36%]`}>Customer</th><th className={`${th} w-[26%]`}>Area</th><th className={`${th} w-[21%]`}>Product</th><th className={`${th} w-[17%]`}>Status</th></tr></thead>
        <tbody className="max-md:block">
          {orders.map((o) => {
            const fix = o.pin === "fix";
            const open = (e: MouseEvent) => { if (fix && !(e.target as HTMLElement).closest("button")) onFix(o); };
            return (
              <tr key={o.id} onClick={open} data-testid="order-row"
                className={`max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-3 max-md:px-3 max-md:py-2 ${fix ? "cursor-pointer [&>td]:bg-rw-highlight [&>td:first-child]:rounded-l-[10px] [&>td:last-child]:rounded-r-[10px] max-md:rounded-[10px] max-md:bg-rw-highlight" : ""}`}>
                <td className="border-b border-rw-divider px-3 py-[11px] text-[17px] font-extrabold max-md:col-start-1 max-md:border-0 max-md:p-0">{o.name}</td>
                <td className="border-b border-rw-divider px-3 py-[11px] text-[15px] text-rw-muted max-md:col-start-1 max-md:border-0 max-md:p-0"><span className="sr-only md:hidden">Area: </span>{o.area}</td>
                <td className="border-b border-rw-divider px-3 py-[11px] text-[15px] text-rw-muted max-md:col-start-1 max-md:border-0 max-md:p-0"><span className="sr-only md:hidden">Product: </span>{o.product}</td>
                <td className="border-b border-rw-divider px-3 py-[11px] max-md:col-start-2 max-md:row-start-1 max-md:border-0 max-md:p-0">
                  {fix
                    ? <button type="button" aria-label={`Fix pin, ${o.name}`} onClick={() => onFix(o)} className="-m-2 inline-flex min-h-11 items-center rounded-full p-2 text-base"><StatusDot tone="amber">Fix pin</StatusDot></button>
                    : <StatusDot tone="green"><span className="sr-only">Status: </span>Ready</StatusDot>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function Routes({ s }: { s: Ctx["s"] }) {
  const issued = s.plan === "issued";
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-[26px]">
      {RIDERS.map((r, i) => (
        <Card key={r.name} rule={i === 0 ? "teal" : "blue"} className="p-5 pt-6" label={`${r.name}'s route`}>
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-[25px] font-extrabold tracking-[-0.03em]">{r.name}</h2><p className="text-base font-bold text-rw-muted">{ROUTE_STATS[r.name]}</p></div>
          <ol className="mt-4 space-y-[17px]">
            {routeOf(s, r.name).map((o) => (
              <li key={o.id} className="flex items-center gap-3">
                <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-full bg-rw-ink text-sm font-extrabold text-rw-paper">{o.seq}</span>
                <span className="min-w-0"><span className="block text-[17px] font-extrabold leading-tight">{o.name}</span><span className="block text-[15px] text-rw-muted">{o.area} · {o.product}</span></span>
              </li>
            ))}
          </ol>
          <p className="mt-3"><StatusDot tone={issued ? "green" : "blue"}>{issued ? "Route issued" : "Route ready"}</StatusDot></p>
        </Card>
      ))}
    </div>
  );
}

/** A mini-map the admin can click, or move with the arrow keys, to place the pin. Moving it confirms it. */
function PinDrawer({ order, onClose, onSave }: { order: Order | null; onClose: () => void; onSave: (id: string) => void }) {
  return (
    <Sheet open={!!order} onClose={onClose} title="Fix pin" variant="drawer">
      {order && <PinBody key={order.id} order={order} onSave={onSave} />}
    </Sheet>
  );
}
function PinBody({ order, onSave }: { order: Order; onSave: (id: string) => void }) {
  const [pin, setPin] = useState({ x: 320, y: 140 }), [moved, setMoved] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const move = (x: number, y: number) => { setPin({ x: Math.max(20, Math.min(620, x)), y: Math.max(30, Math.min(320, y)) }); setMoved(true); };
  const click = (e: MouseEvent<HTMLDivElement>) => {
    const r = box.current!.getBoundingClientRect();
    move(((e.clientX - r.left) / r.width) * 640, ((e.clientY - r.top) / r.height) * 340);
  };
  const key = (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
    if (d) { e.preventDefault(); move(pin.x + d[0], pin.y + d[1]); }
  };
  return (
    <div className="mt-3">
      <p className="text-[22px] font-extrabold tracking-[-0.03em]">{order.name}</p>
      <p className="mt-1 text-[17px] text-rw-muted">{order.area} · {order.product}</p>
      <p className="mt-3 text-[17px] text-rw-muted">Phone {order.phone.slice(0, 2)}XXX XXXXX</p>
      <div ref={box} role="application" aria-label="Pin position. Use the arrow keys to move the pin." tabIndex={0} onClick={click} onKeyDown={key}
        className="mt-5 aspect-[640/340] w-full cursor-crosshair overflow-hidden rounded-[20px] border border-rw-line bg-rw-map">
        <svg viewBox="0 0 640 340" className="size-full" aria-hidden="true">
          {[40, 110, 185, 265, 320].map((y, i) => <path key={y} d={`M0 ${y} L640 ${y - 8 + i * 2}`} stroke="#c9dccb" strokeWidth="10" />)}
          {[60, 190, 320, 440, 590].map((x, i) => <path key={x} d={`M${x} 0 L${x - 30 + i * 4} 340`} stroke="#fbf7ec" strokeWidth="12" />)}
          <g transform={`translate(${pin.x} ${pin.y})`}><path d="M0 52 L-22 14 A26 26 0 1 1 22 14 Z" fill="#d97706" stroke="#11110f" strokeWidth="3" strokeLinejoin="round" /><circle cx="0" cy="-8" r="8" fill="#fff8e6" /></g>
        </svg>
      </div>
      <p className="mt-4 min-h-6" role="status">{moved ? <StatusDot tone="green" className="text-[17px]">Pin confirmed</StatusDot> : <StatusDot tone="amber" className="text-[17px]">Pin not confirmed</StatusDot>}</p>
      <button type="button" disabled={!moved} onClick={() => onSave(order.id)} className={`${blackPill} mt-6 h-14 w-full text-lg disabled:opacity-40`}>Save pin</button>
    </div>
  );
}
