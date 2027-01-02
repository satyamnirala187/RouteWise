import type { DeliveryItem, DeliveryView, Status } from "../api";
import type { Change } from "../offline/queue";
import type { Photo } from "../photo";
import { inputClass, outlinePill, StatusDot } from "../ui/primitives";

/** " · 2 queued", or nothing. */
export const queuedText = (n: number) => (n > 0 ? ` · ${n} queued` : "");

export type ToastText = { shown: string; saved?: string } | null;   // `saved` names the order, for screen readers
export function Toast({ toast }: { toast: ToastText }) {
  return (
    <p role="status" aria-live="polite" data-testid="toast" className="pointer-events-none fixed inset-x-0 top-24 z-30 flex justify-center px-5">
      {toast && (
        <span className="rounded-full bg-rw-ink px-6 py-3 text-[17px] font-extrabold text-rw-paper">
          {toast.saved && <span className="sr-only">{toast.saved}</span>}<span aria-hidden={!!toast.saved}>{toast.shown}</span>
        </span>
      )}
    </p>
  );
}
export const waitingToast = (item: DeliveryItem, target: Status): ToastText => ({ saved: `${item.order_code} waiting to sync as ${target}.`, shown: `${target} · waiting to sync` });

/** Which round, shown only while a rider has two or more unfinished ones. A round is named by when it was made. */
export function RoundSelect({ rounds, value, onChange }: { rounds: { id: string; created_at: string; left: number }[]; value: string | null; onChange: (id: string) => void }) {
  const made = (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <select aria-label="Round" className={`${inputClass} mb-2`} value={value ?? ""} onChange={(e) => { e.target.blur(); onChange(e.target.value); }}>
      {rounds.map((r) => <option key={r.id} value={r.id}>{made(r.created_at)} · {r.left > 0 ? `${r.left} left` : "no route yet"}</option>)}
    </select>
  );
}

/** Changes the server refused, until the rider retries or dismisses them. The orders themselves show the server's status. */
export function NotSaved({ refused, view, onRetry, onDismiss }: {
  refused: Change[]; view: DeliveryView; onRetry: (item: DeliveryItem, target: Status, photo?: Photo) => void; onDismiss: (c: Change) => void;
}) {
  const items = [...view.sequence.flatMap((s) => s.orders), ...view.unsequenced, ...view.postponed, ...view.completed];
  return refused.map((c) => {
    const item = items.find((o) => o.id === c.order_id);
    return (
      <div key={c.op_id} role="alert" data-testid="not-saved" data-order={c.order_code} className="py-2">
        <StatusDot tone="red">Not saved: {c.status}</StatusDot>
        <p className="pl-4 text-rw-muted">{item ? `${item.customer_name} · now ${item.status}` : `${c.order_code} · not on this route`}</p>
        <div className="mt-2 flex gap-2 pl-4">
          {item && item.status !== "Completed" && item.status !== c.status && <button type="button" className={outlinePill} onClick={() => onRetry(item, c.status, c.photo)}>Retry</button>}
          <button type="button" className={outlinePill} onClick={() => onDismiss(c)}>Dismiss</button>
        </div>
      </div>
    );
  });
}
