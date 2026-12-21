// PROTOTYPE ONLY. Orders: search and filters, a fix queue for partial-success imports, bulk assignment, same-building grouping
// and a focused edit drawer. Nothing is saved anywhere; the production Orders page is untouched.
import { useMemo, useState, type FormEvent } from "react";
import { STATUSES, type Status } from "../api";
import { StatusPill } from "../components/Badges";
import { card, inputClass, primaryButton, secondaryButton } from "../components/ui";
import { useIsWide } from "../useIsWide";
import type { Ctx } from "./ctx";
import { assignOrders, filterOrders, fixItem, groupOrders, patchOrder, type POrder } from "./model";
import { Chip, Dialog, ProtoNote } from "./parts";

const PIN: Record<POrder["pin"], { label: string; tone: "ok" | "warn" | "bad" }> = { ok: { label: "Pinned", tone: "ok" }, outside: { label: "Outside area", tone: "warn" }, needs_pin: { label: "Needs pin", tone: "bad" } };

export default function Orders({ s, update, say }: Ctx) {
  const wide = useIsWide();
  const [query, setQuery] = useState(""), [status, setStatus] = useState<Status | "All">("All"), [attention, setAttention] = useState(false);
  const [picked, setPicked] = useState<string[]>([]), [rider, setRider] = useState(""), [editing, setEditing] = useState<POrder | null>(null);
  const shown = useMemo(() => filterOrders(s.orders, { query, status, attention }), [s.orders, query, status, attention]);
  const riderName = (id: string | null) => s.riders.find((r) => r.id === id)?.name ?? "Unassigned";
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allShown = shown.length > 0 && shown.every((o) => picked.includes(o.id));
  const assignable = s.riders.filter((r) => r.inRound && r.account === "active");
  const pairs = s.orders.filter((o) => o.samePinWith && !o.group && o.code < o.samePinWith)
    .map((o) => ({ a: o, b: s.orders.find((x) => x.code === o.samePinWith && !x.group) })).filter((p): p is { a: POrder; b: POrder } => !!p.b);
  const grouped = s.orders.filter((o) => o.group);
  const errors = s.fixQueue.filter((f) => f.severity === "error"), warns = s.fixQueue.filter((f) => f.severity === "warning");

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Orders</h1>

      {s.fixQueue.length > 0 && (
        <section className="rounded-xl bg-amber-50 p-4 ring-1 ring-amber-300" aria-labelledby="fix-title" data-testid="fix-queue">
          <h2 id="fix-title" className="text-lg font-semibold text-amber-950">Fix queue <span className="font-normal">({errors.length} to fix, {warns.length} to check)</span></h2>
          <p className="text-sm text-amber-950">{s.totalRows - errors.filter((e) => !e.imported).length} of {s.totalRows} rows from {s.fileName} were imported. The rest wait here; nothing else is blocked by them.</p>
          <ul className="mt-3 space-y-2">
            {[...errors, ...warns].map((f) => (
              <li key={f.id} className="flex flex-col gap-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200 md:flex-row md:items-center" data-testid="fix-item">
                <span className="self-start"><Chip tone={f.severity === "error" ? "bad" : "warn"}>{f.severity === "error" ? "Fix" : "Check"}</Chip></span>
                <span className="min-w-0 flex-1"><b>Row {f.row}</b> · {f.name}<span className="block text-slate-700">{f.message}</span></span>
                <button type="button" className={secondaryButton} aria-label={`${f.imported ? "Mark fixed" : "Add corrected row"}: row ${f.row}`}
                  onClick={() => update((x) => fixItem(x, f.id), `Row ${f.row} ${f.imported ? "fixed" : "added as an order"} (prototype).`)}>{f.imported ? "Mark fixed" : "Add corrected row"}</button>
              </li>
            ))}
          </ul>
          <div className="mt-2"><ProtoNote>Fixing is simulated. Today an import with any error is rejected as a whole; partial success is a proposed change.</ProtoNote></div>
        </section>
      )}

      {pairs.length > 0 && (
        <section className={`${card} space-y-2`} aria-labelledby="group-title">
          <h2 id="group-title" className="text-lg font-semibold">Same-building suggestions</h2>
          {pairs.map(({ a, b }) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="mr-auto"><b>{a.code}</b> and <b>{b.code}</b> have the identical pin.</span>
              <button type="button" className={secondaryButton} onClick={() => update((x) => groupOrders(x, a.id, b.id), `${a.code} and ${b.code} grouped as one stop.`)}>Group as one stop</button>
            </div>
          ))}
        </section>
      )}
      {grouped.length > 0 && <p className="text-sm text-slate-700" role="status">Grouped as one stop: {grouped.map((o) => o.code).join(", ")}.</p>}

      <section aria-label="Find orders" className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-end">
        <label className="text-sm font-medium">Search<input type="search" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Code, name or product" /></label>
        <label className="text-sm font-medium">Status
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as Status | "All")}><option value="All">All</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={attention} onChange={(e) => setAttention(e.target.checked)} />Needs attention only</label>
      </section>

      <div className={`${card} flex flex-wrap items-end gap-2`} role="group" aria-label="Bulk assignment">
        <p className="mr-auto text-sm" role="status" data-testid="picked-count">{picked.length ? `${picked.length} selected` : "Select orders to assign them to a rider."}</p>
        <label className="text-sm font-medium">Assign to
          <select className={`${inputClass} min-w-40`} value={rider} onChange={(e) => setRider(e.target.value)}><option value="">Choose a rider</option>{assignable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <button type="button" className={primaryButton} disabled={!picked.length || !rider}
          onClick={() => { update((x) => assignOrders(x, picked, rider), `${picked.length} order(s) assigned to ${riderName(rider)} (prototype).`); setPicked([]); }}>Assign</button>
      </div>

      <p className="text-sm text-slate-700" role="status">{shown.length} of {s.orders.length} orders</p>
      {shown.length === 0 ? <p className={`${card} text-slate-700`}>No orders match. Clear the search or filters.</p> : wide ? (
        <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
          <table className="w-full text-left text-sm" data-testid="orders-table">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600"><tr>
              <th className="w-12 px-3 py-2"><input type="checkbox" className="size-5" aria-label="Select all shown" checked={allShown} onChange={() => setPicked(allShown ? [] : shown.map((o) => o.id))} /></th>
              <th className="px-3 py-2">Order</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Product</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Rider</th><th className="px-3 py-2"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((o) => (
                <tr key={o.id} className={o.pin !== "ok" ? "bg-red-50/40" : ""}>
                  <td className="px-3 py-1"><input type="checkbox" className="size-5" aria-label={`Select ${o.code}`} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} /></td>
                  <td className="px-3 py-2 font-semibold">{o.code}{o.group && <span className="ml-1"><Chip>Shared stop</Chip></span>}</td>
                  <td className="px-3 py-2">{o.name}</td><td className="px-3 py-2">{o.product}</td><td className="px-3 py-2"><StatusPill status={o.status} /></td>
                  <td className="px-3 py-2"><Chip tone={PIN[o.pin].tone}>{PIN[o.pin].label}</Chip></td><td className="px-3 py-2">{riderName(o.riderId)}</td>
                  <td className="px-3 py-1 text-right"><button type="button" className="min-h-11 rounded-md px-3 font-semibold text-brand-700 hover:bg-slate-50" aria-label={`Edit ${o.code}`} onClick={() => setEditing(o)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-3" data-testid="orders-cards">
          {shown.map((o) => (
            <li key={o.id} className={`${card} space-y-1 ${o.pin !== "ok" ? "ring-red-300" : ""}`}>
              <div className="flex items-center gap-2">
                <label className="flex size-11 shrink-0 items-center justify-center"><input type="checkbox" className="size-5" aria-label={`Select ${o.code}`} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} /></label>
                <span className="mr-auto font-semibold">{o.code}</span><StatusPill status={o.status} />
              </div>
              <p className="text-sm">{o.name} · {o.product}</p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700"><Chip tone={PIN[o.pin].tone}>{PIN[o.pin].label}</Chip>{o.group && <Chip>Shared stop</Chip>}{riderName(o.riderId)}</p>
              <button type="button" className={secondaryButton} aria-label={`Edit ${o.code}`} onClick={() => setEditing(o)}>Edit</button>
            </li>
          ))}
        </ul>
      )}

      <EditDrawer order={editing} onClose={() => setEditing(null)} onSave={(id, p) => { update((x) => patchOrder(x, id, p), `${editing?.code} saved (prototype).`); setEditing(null); }} say={say} />
    </div>
  );
}

function EditDrawer({ order, onClose, onSave }: { order: POrder | null; onClose: () => void; onSave: (id: string, p: Pick<POrder, "name" | "product" | "contact" | "status">) => void; say: (m: string) => void }) {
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
