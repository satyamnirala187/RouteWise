import { useState, type FormEvent } from "react";
import { api, ApiError, STATUSES, type AdminOrder, type GoodsPlace, type RoundRider } from "../api";
import { blackPill, inputClass, outlinePill, StatusDot } from "../ui/primitives";
import { mapsUrl, Message, parseCoords, type Note } from "./ui";

const label = "block text-base font-bold";
const field = `${inputClass} mt-1 font-normal`;
const submit = `${blackPill} w-full disabled:opacity-40`;

export default function OrderEditor({ order, place, riders = [], part, onSaved, onUnauthorized }: {
  order: AdminOrder;
  place?: GoodsPlace | null;  // the round's: an order cannot leave it alone
  riders?: RoundRider[];  // participating riders of the round (owner-lock choices)
  part?: "location";      // the Fix-pin drawer shows only the location forms
  onSaved: (o: AdminOrder) => void;
  onUnauthorized: () => void;
}) {
  const [form, setForm] = useState({
    customer_name: order.customer_name,
    product: order.product,
    quantity: String(order.quantity ?? ""),
    contact: order.contact,
    instructions: order.instructions ?? "",
    status: order.status,
    reason: order.not_delivered_reason ?? "",
  });
  const [coords, setCoords] = useState(order.location.lat != null ? `${order.location.lat}, ${order.location.lng}` : "");
  const [link, setLink] = useState(order.location_link);
  const [lock, setLock] = useState(order.planning.locked_rider_id ?? "");
  const [priority, setPriority] = useState(order.planning.first_priority);
  const [message, setMessage] = useState<Note>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<AdminOrder>, ok: string) {
    setBusy(true);
    setMessage(null);
    try {
      const updated = await fn();
      onSaved(updated);
      // A pin edit may take the order out of its stop group (4C); say so, with the usual result.
      const text = [updated.warning ?? ok, updated.stop_group_notice].filter(Boolean).join(" ");
      setMessage(updated.warning || updated.stop_group_notice ? { kind: "warn", text } : { kind: "ok", text });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onUnauthorized();
      const details = e instanceof ApiError && e.details.length ? ` (${e.details.join(", ")})` : "";
      setMessage({ kind: "error", text: (e instanceof ApiError ? e.message : "Save failed.") + details });
    } finally {
      setBusy(false);
    }
  }

  function saveDetails(e: FormEvent) {
    e.preventDefault();
    const instructions = form.instructions.trim();
    run(() => api<AdminOrder>(`/api/admin/orders/${order.id}`, {
      method: "PATCH",
      json: {
        version: order.version,
        customer_name: form.customer_name,
        product: form.product,
        ...(form.quantity && { quantity: Number(form.quantity) }),
        contact: form.contact,
        status: form.status,
        ...(form.status === "Not delivered" && { not_delivered_reason: form.reason }),
        ...(instructions ? { instructions } : { clear_instructions: true }),
      },
    }), "Saved.");
  }

  function savePin(e: FormEvent) {
    e.preventDefault();
    const c = parseCoords(coords);
    if (!c) return setMessage({ kind: "error", text: "Enter coordinates as latitude, longitude (e.g. 28.6883, 77.2148)." });
    run(() => api<AdminOrder>(`/api/admin/orders/${order.id}/pin`, {
      method: "POST", json: { version: order.version, lat: c[0], lng: c[1] },
    }), "Pin saved.");
  }

  function checkLink(e: FormEvent) {
    e.preventDefault();
    run(() => api<AdminOrder>(`/api/admin/orders/${order.id}/location-link`, {
      method: "POST", json: { version: order.version, link },
    }), "Link checked.");
  }

  function savePlanning(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      let current = order;
      if ((current.planning.locked_rider_id ?? "") !== lock) {
        current = await api<AdminOrder>(`/api/admin/orders/${order.id}/lock`, {
          method: "PUT", json: { version: current.version, rider_id: lock || null },
        });
        onSaved(current);
      }
      if (current.planning.first_priority !== priority) {
        current = await api<AdminOrder>(`/api/admin/orders/${order.id}/priority`, {
          method: "PUT", json: { version: current.version, first_priority: priority },
        });
      }
      return current;
    }, "Planning settings saved.");
  }

  const names = Object.fromEntries(riders.map((r) => [r.rider_id, r.display_name]));
  const assigned = order.planning.assigned_rider_id;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="space-y-5" data-testid="order-editor">
      {!part && <form onSubmit={saveDetails} className="space-y-3">
        <label className={label}>Name<input className={field} value={form.customer_name} onChange={set("customer_name")} required /></label>
        <label className={label}>Product<input className={field} value={form.product} onChange={set("product")} required /></label>
        <label className={label}>Quantity<input className={field} type="number" min={1} max={9999} step={1} inputMode="numeric" value={form.quantity} onChange={set("quantity")} required={order.quantity !== null} /></label>
        {place && <p className={label} data-testid="order-place">Place {place}</p>}
        <label className={label}>Contact<input className={field} value={form.contact} onChange={set("contact")} inputMode="tel" required /></label>
        <label className={label}>Status
          <select className={field} value={form.status} onChange={set("status")}>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        {form.status === "Not delivered" && <label className={label}>Reason<input className={field} value={form.reason} onChange={set("reason")} maxLength={200} required /></label>}
        <label className={label}>Delivery instructions (optional)
          <textarea className={`${field} py-2`} rows={2} value={form.instructions} onChange={set("instructions")} />
        </label>
        <button disabled={busy} className={submit}>Save details</button>
      </form>}

      <div className={part ? "space-y-3" : "space-y-3 border-t-2 border-rw-divider pt-4"}>
        {!part && <h3 className="text-lg font-extrabold">Location</h3>}
        {order.location.state !== "resolved" && <p><StatusDot tone="red">Needs a pin: {order.location.note}</StatusDot></p>}
        <form onSubmit={savePin} className="space-y-3">
          <label className={label}>Set pin manually (latitude, longitude)
            <input className={field} value={coords} onChange={(e) => setCoords(e.target.value)} placeholder="28.6883, 77.2148" />
          </label>
          <button disabled={busy} className={submit}>Save pin</button>
        </form>
        <form onSubmit={checkLink} className="space-y-3">
          <label className={label}>Or replace the Google Maps link
            <input className={field} value={link} onChange={(e) => setLink(e.target.value)} />
          </label>
          <button disabled={busy} className={`${outlinePill} w-full`}>Check link</button>
        </form>
        {order.location.lat != null && order.location.lng != null && (
          <a className="inline-flex min-h-11 items-center font-bold text-rw-tealdark underline" target="_blank" rel="noopener noreferrer"
            href={mapsUrl(order.location.lat, order.location.lng)}>Check this pin in Google Maps ↗</a>
        )}
      </div>
      {!part && <form onSubmit={savePlanning} className="space-y-3 border-t-2 border-rw-divider pt-4" aria-label="Planning">
        <h3 className="text-lg font-extrabold">Planning</h3>
        <p className="text-rw-muted" data-testid="assigned-rider">
          Assigned rider: <b className="text-rw-ink">{assigned ? names[assigned] ?? "a rider not in this round" : "none yet"}</b>
        </p>
        <label className={label}>Owner lock
          <select className={field} value={lock} onChange={(e) => setLock(e.target.value)}>
            <option value="">No lock (the optimizer chooses)</option>
            {riders.map((r) => <option key={r.rider_id} value={r.rider_id}>Lock to {r.display_name}</option>)}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-base font-bold">
          <input type="checkbox" className="size-5 accent-rw-ink" checked={priority} onChange={(e) => setPriority(e.target.checked)}
            disabled={order.status !== "Pending" && !order.planning.first_priority} />
          First delivery of its rider's route
        </label>
        <button disabled={busy} className={submit}>Save planning</button>
      </form>}
      <Message note={message} />
    </div>
  );
}
