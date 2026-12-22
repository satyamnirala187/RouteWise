// PROTOTYPE ONLY. Orders answers one question: which orders need attention? Problems first; the full list is collapsed behind one
// line. Selecting, grouping and editing show up only when you ask for them or when they apply. Nothing is saved anywhere.
import { useMemo, useState, type FormEvent } from "react";
import { STATUSES, type Status } from "../api";
import type { Ctx } from "./ctx";
import { assignOrders, filterOrders, fixItem, groupOrders, patchOrder, type POrder } from "./model";
import { Chip, Dialog, inputClass, linkButton, More, PageHead, panel, primaryButton, secondaryButton, type Tone } from "./parts";

const STATUS_TONE: Record<Status, Tone> = { Pending: "neutral", Postponed: "warn", Completed: "ok" };

export default function Orders({ s, update }: Ctx) {
  const [query, setQuery] = useState(""), [status, setStatus] = useState<Status | "All">("All");
  const [selecting, setSelecting] = useState(false), [picked, setPicked] = useState<string[]>([]), [rider, setRider] = useState("");
  const [editing, setEditing] = useState<POrder | null>(null);
  const shown = useMemo(() => filterOrders(s.orders, { query, status }), [s.orders, query, status]);
  const riderName = (id: string | null) => s.riders.find((r) => r.id === id)?.name ?? "Unassigned";
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const assignable = s.riders.filter((r) => r.inRound && r.account === "active");
  const pair = s.orders.filter((o) => o.samePinWith && !o.group && o.code < o.samePinWith)
    .map((o) => ({ a: o, b: s.orders.find((x) => x.code === o.samePinWith && !x.group) })).find((p): p is { a: POrder; b: POrder } => !!p.b);
  const errors = s.fixQueue.filter((f) => f.severity === "error"), warns = s.fixQueue.filter((f) => f.severity === "warning");
  const fix = (f: (typeof s.fixQueue)[number]) => (
    <li key={f.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center" data-testid="fix-item">
      <p className="min-w-0 flex-1"><span className="block text-sm font-semibold">Row {f.row} · {f.name}</span><span className="block text-sm text-slate-600">{f.message}</span></p>
      <button type="button" className={secondaryButton} aria-label={`${f.imported ? "Mark fixed" : "Add corrected row"}: row ${f.row}`}
        onClick={() => update((x) => fixItem(x, f.id), `Row ${f.row} ${f.imported ? "fixed" : "added as an order"}.`)}>{f.imported ? "Mark fixed" : "Add corrected row"}</button>
    </li>
  );

  return (
    <div className="space-y-6">
      <PageHead title="Orders">{errors.length === 0 && <p role="status" className="text-base text-slate-600">No orders need fixing.</p>}</PageHead>
      {errors.length > 0 ? (
        <section aria-labelledby="fix-title" data-testid="fix-queue" className="space-y-2">
          <h2 id="fix-title" className="text-base font-semibold">{errors.length} order{errors.length > 1 ? "s" : ""} need{errors.length > 1 ? "" : "s"} fixing</h2>
          <ul className={`${panel} [&>li]:px-4`}>{errors.map(fix)}</ul>
        </section>
      ) : null}

      {warns.length > 0 && <More summary={`${warns.length} warning${warns.length > 1 ? "s" : ""} to check`}><ul className="divide-y divide-slate-200">{warns.map(fix)}</ul></More>}

      <More summary={`All orders (${s.orders.length})`} open={errors.length === 0}>
        <div className="space-y-4">
          {pair && (
            <p className="flex flex-wrap items-center gap-x-3 text-slate-700" data-testid="group-suggestion">
              <span><b>{pair.a.code}</b> and <b>{pair.b.code}</b> share a pin.</span>
              <button type="button" className={linkButton} onClick={() => update((x) => groupOrders(x, pair.a.id, pair.b.id), `${pair.a.code} and ${pair.b.code} grouped as one stop.`)}>Group as one stop</button>
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40 flex-1 text-xs font-medium text-slate-600">Search<input type="search" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
            <label className="text-xs font-medium text-slate-600">Status
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as Status | "All")}><option value="All">All</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <button type="button" className={secondaryButton} aria-pressed={selecting}
              onClick={() => { setSelecting((v) => !v); setPicked([]); }}>{selecting ? "Done selecting" : "Select orders"}</button>
          </div>
          {picked.length > 0 && (
            <div role="group" aria-label="Assign selected orders" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p role="status" className="mr-auto font-medium" data-testid="picked-count">{picked.length} selected</p>
              <label className="text-xs font-medium text-slate-600">Assign to
                <select className={`${inputClass} min-w-40`} value={rider} onChange={(e) => setRider(e.target.value)}><option value="">Choose a rider</option>{assignable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              <button type="button" className={primaryButton} disabled={!rider}
                onClick={() => { update((x) => assignOrders(x, picked, rider), `${picked.length} order(s) assigned to ${riderName(rider)}.`); setPicked([]); setSelecting(false); }}>Assign</button>
            </div>
          )}
          {shown.length === 0 ? <p className="text-sm text-slate-600">No orders match.</p> : (
            <ul className="divide-y divide-slate-200 border-y border-slate-200" data-testid="orders-list">
              {shown.map((o) => (
                <li key={o.id} className="flex min-h-16 items-center gap-2 py-1">
                  {selecting && <label className="flex size-11 shrink-0 items-center justify-center"><input type="checkbox" className="size-5" aria-label={`Select ${o.code}`} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} /></label>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{o.name}</p>
                    <p className="truncate text-sm text-slate-600">{o.code} · {riderName(o.riderId)}{o.group ? " · shared stop" : ""}{o.pin !== "ok" && <span className="font-medium text-red-800"> · {o.pin === "outside" ? "outside area" : "needs pin"}</span>}</p>
                  </div>
                  {o.status !== "Pending" && <Chip tone={STATUS_TONE[o.status]}>{o.status}</Chip>}
                  <button type="button" className={`${linkButton} shrink-0`} aria-label={`Edit ${o.code}`} onClick={() => setEditing(o)}>Edit</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </More>
      <EditDrawer order={editing} onClose={() => setEditing(null)} onSave={(id, p) => { update((x) => patchOrder(x, id, p), `${editing?.code} saved.`); setEditing(null); }} />
    </div>
  );
}

function EditDrawer({ order, onClose, onSave }: { order: POrder | null; onClose: () => void; onSave: (id: string, p: Pick<POrder, "name" | "product" | "contact" | "status">) => void }) {
  return <Dialog open={!!order} onClose={onClose} title={order ? `Edit ${order.code}` : "Edit order"} variant="drawer">{order && <EditForm key={order.id} order={order} onClose={onClose} onSave={onSave} />}</Dialog>;
}
function EditForm({ order, onClose, onSave }: { order: POrder; onClose: () => void; onSave: (id: string, p: Pick<POrder, "name" | "product" | "contact" | "status">) => void }) {
  const [name, setName] = useState(order.name), [product, setProduct] = useState(order.product), [contact, setContact] = useState(order.contact), [status, setStatus] = useState<Status>(order.status);
  const [err, setErr] = useState<string | null>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !product.trim()) return setErr("Customer and product are required.");
    if (contact.replace(/\D/g, "").length < 10) return setErr("Contact needs at least 10 digits.");
    onSave(order.id, { name: name.trim(), product: product.trim(), contact: contact.trim(), status });
  }
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label className="block text-xs font-medium text-slate-600">Customer<input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-xs font-medium text-slate-600">Product<input className={inputClass} value={product} onChange={(e) => setProduct(e.target.value)} /></label>
      <label className="block text-xs font-medium text-slate-600">Contact<input className={inputClass} inputMode="tel" value={contact} onChange={(e) => setContact(e.target.value)} /></label>
      <label className="block text-xs font-medium text-slate-600">Status<select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as Status)}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></label>
      {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondaryButton} onClick={onClose}>Cancel</button><button className={primaryButton}>Save order</button></div>
    </form>
  );
}
