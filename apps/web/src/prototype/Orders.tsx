// PROTOTYPE ONLY. Orders answers one question: which orders need attention? Problems first; the full list is collapsed behind one
// line. Selecting, grouping and editing show up only when you ask for them or when they apply. Nothing is saved anywhere.
import { useMemo, useState, type FormEvent } from "react";
import { STATUSES, type Status } from "../api";
import { inputClass, primaryButton, secondaryButton } from "../components/ui";
import type { Ctx } from "./ctx";
import { assignOrders, filterOrders, fixItem, groupOrders, patchOrder, type POrder } from "./model";
import { Dialog, More, ProtoNote } from "./parts";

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
      <p className="min-w-0 flex-1"><span className="block text-base font-medium">Row {f.row} · {f.name}</span><span className="block text-slate-600">{f.message}</span></p>
      <button type="button" className={secondaryButton} aria-label={`${f.imported ? "Mark fixed" : "Add corrected row"}: row ${f.row}`}
        onClick={() => update((x) => fixItem(x, f.id), `Row ${f.row} ${f.imported ? "fixed" : "added as an order"} (prototype).`)}>{f.imported ? "Mark fixed" : "Add corrected row"}</button>
    </li>
  );

  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Orders</h1>
      {errors.length > 0 ? (
        <section aria-labelledby="fix-title" data-testid="fix-queue" className="space-y-2">
          <h2 id="fix-title" className="text-2xl font-semibold leading-snug">{errors.length} order{errors.length > 1 ? "s" : ""} need{errors.length > 1 ? "" : "s"} fixing.</h2>
          <p className="text-slate-600">{s.totalRows - errors.filter((e) => !e.imported).length} of {s.totalRows} rows from {s.fileName} were imported. Fix the rest here; nothing else waits on them.</p>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">{errors.map(fix)}</ul>
        </section>
      ) : <p role="status" className="text-2xl font-semibold leading-snug">No orders need fixing.</p>}

      {warns.length > 0 && <More summary={`${warns.length} warning${warns.length > 1 ? "s" : ""} to check`}><ul className="divide-y divide-slate-200">{warns.map(fix)}</ul></More>}

      <More summary={`All orders (${s.orders.length})`} open={errors.length === 0}>
        <div className="space-y-4">
          {pair && (
            <p className="flex flex-wrap items-center gap-x-3 text-slate-700" data-testid="group-suggestion">
              <span><b>{pair.a.code}</b> and <b>{pair.b.code}</b> share the same pin.</span>
              <button type="button" className="min-h-11 font-semibold text-brand-700 underline" onClick={() => update((x) => groupOrders(x, pair.a.id, pair.b.id), `${pair.a.code} and ${pair.b.code} grouped as one stop.`)}>Group as one stop</button>
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40 flex-1 text-sm font-medium">Search<input type="search" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Code, name or product" /></label>
            <label className="text-sm font-medium">Status
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as Status | "All")}><option value="All">All</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <button type="button" className="min-h-11 rounded-md px-3 font-medium text-slate-700 hover:bg-slate-100" aria-pressed={selecting}
              onClick={() => { setSelecting((v) => !v); setPicked([]); }}>{selecting ? "Done selecting" : "Select orders"}</button>
          </div>
          {picked.length > 0 && (
            <div role="group" aria-label="Assign selected orders" className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-100 p-3">
              <p role="status" className="mr-auto font-medium" data-testid="picked-count">{picked.length} selected</p>
              <label className="text-sm font-medium">Assign to
                <select className={`${inputClass} min-w-40`} value={rider} onChange={(e) => setRider(e.target.value)}><option value="">Choose a rider</option>{assignable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              <button type="button" className={primaryButton} disabled={!rider}
                onClick={() => { update((x) => assignOrders(x, picked, rider), `${picked.length} order(s) assigned to ${riderName(rider)} (prototype).`); setPicked([]); setSelecting(false); }}>Assign</button>
            </div>
          )}
          {shown.length === 0 ? <p className="text-slate-600">No orders match. Clear the search or filter.</p> : (
            <ul className="divide-y divide-slate-200 border-y border-slate-200" data-testid="orders-list">
              {shown.map((o) => (
                <li key={o.id} className="flex min-h-16 items-center gap-2 py-1">
                  {selecting && <label className="flex size-11 shrink-0 items-center justify-center"><input type="checkbox" className="size-5" aria-label={`Select ${o.code}`} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} /></label>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium">{o.name}</p>
                    <p className="truncate text-slate-600">{o.code} · {o.status} · {riderName(o.riderId)}{o.group ? " · shared stop" : ""}{o.pin !== "ok" && <span className="font-medium text-red-800"> · {o.pin === "outside" ? "outside area" : "needs pin"}</span>}</p>
                  </div>
                  <button type="button" className="min-h-11 shrink-0 rounded-md px-3 font-semibold text-brand-700 hover:bg-slate-100" aria-label={`Edit ${o.code}`} onClick={() => setEditing(o)}>Edit</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </More>
      <ProtoNote>Fixing, assigning and grouping are simulated. Today an import with any error is rejected as a whole; partial success is a proposed change.</ProtoNote>
      <EditDrawer order={editing} onClose={() => setEditing(null)} onSave={(id, p) => { update((x) => patchOrder(x, id, p), `${editing?.code} saved (prototype).`); setEditing(null); }} />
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
      <label className="block text-sm font-medium">Customer<input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-sm font-medium">Product<input className={inputClass} value={product} onChange={(e) => setProduct(e.target.value)} /></label>
      <label className="block text-sm font-medium">Contact<input className={inputClass} inputMode="tel" value={contact} onChange={(e) => setContact(e.target.value)} /></label>
      <label className="block text-sm font-medium">Status<select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as Status)}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></label>
      {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondaryButton} onClick={onClose}>Cancel</button><button className={primaryButton}>Save order</button></div>
    </form>
  );
}
