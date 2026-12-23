import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { DeliveryItem, Status } from "../api";
import DeliveryView from "../components/DeliveryView";
import { NotSaved, queuedText, Toast, waitingToast, type ToastText } from "../components/Queue";
import Shell from "../components/Shell";
import { enqueue, update, useQueue, withQueue } from "../offline/queue";
import type { SavedRoute } from "../offline/snapshot";
import { inputClass, outlinePill, StatusDot } from "../ui/primitives";
import { clock, RETRY_MS } from "./RiderPage";

/** The rider's saved route while the server cannot be reached. Status changes wait on the phone; the live page sends them. */
export default function SavedRoutePage({ saved, onRefresh, onSignOut }: { saved: SavedRoute; onRefresh: () => Promise<void>; onSignOut: () => void }) {
  const [params, setParams] = useSearchParams();
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState<{ id: string; target: Status } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastText>(null);
  const [error, setError] = useState(false);
  const { unsent, refused, count, show } = useQueue(saved.username);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);
  const waiting = count > 0;
  useEffect(() => { if (!waiting) return; const t = setInterval(() => { if (!document.hidden) void onRefresh(); }, RETRY_MS); return () => clearInterval(t); }, [waiting, onRefresh]);

  const view = withQueue(saved.rounds.find((r) => r.round_id === params.get("round")) ?? saved.rounds[0], unsent);
  const change = async (item: DeliveryItem, target: Status) => {
    if (saving) return;
    setSaving({ id: item.id, target }); setError(false);
    try { show(await enqueue(saved.username, item, target)); setToast(waitingToast(item, target)); } catch { setError(true); }
    setSaving(null); setConfirming(null);
  };
  const refresh = () => { setChecking(true); void onRefresh().finally(() => setChecking(false)); };
  return (
    <Shell session={saved} onSignOut={onSignOut} queued={count} onSync={refresh}
      status={<StatusDot tone="amber" className="text-left">Offline · saved route from {clock(new Date(saved.saved_at))}{queuedText(count)}</StatusDot>}>
      <Toast toast={toast} />
      <DeliveryView view={view} actions={{ saving, confirming, waiting: new Set(unsent.map((c) => c.order_id)), change: (i, t) => void change(i, t), confirm: setConfirming }}
        notices={<div className="mt-3 empty:hidden">
          {error && <p role="alert"><StatusDot tone="red">Not saved on this phone. Try again.</StatusDot></p>}
          <NotSaved refused={refused} view={view} onRetry={(i, t) => void change(i, t)} onDismiss={(c) => { update((q) => q.filter((o) => o.op_id !== c.op_id)).then(show, () => undefined); }} />
        </div>} />
      <div className="mt-6 flex items-end justify-end gap-2">
        {saved.rounds.length > 1 && (
          <label className="min-w-0 flex-1 font-bold">Round
            <select className={`${inputClass} mt-1`} value={view.round_id} onChange={(e) => setParams({ round: e.target.value })}>
              {saved.rounds.map((r) => <option key={r.round_id} value={r.round_id}>{r.round_name}</option>)}
            </select>
          </label>
        )}
        <button type="button" className={outlinePill} disabled={checking} onClick={refresh}>Refresh</button>
      </div>
    </Shell>
  );
}
