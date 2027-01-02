import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { DeliveryItem, Status } from "../api";
import DeliveryView from "../components/DeliveryView";
import { NotSaved, queuedText, RoundSelect, Toast, waitingToast, type ToastText } from "../components/Queue";
import Shell from "../components/Shell";
import { enqueue, update, useQueue, withQueue } from "../offline/queue";
import type { SavedRoute } from "../offline/snapshot";
import { nextDelivery } from "../next";
import { useProof, type Photo } from "../photo";
import { StatusDot } from "../ui/primitives";
import { clock, RETRY_MS } from "./RiderPage";

/** The rider's saved route while the server cannot be reached. Status changes wait on the phone; the live page sends them. */
export default function SavedRoutePage({ saved, onRefresh, onSignOut }: { saved: SavedRoute; onRefresh: () => Promise<void>; onSignOut: () => void }) {
  const [params, setParams] = useSearchParams();
  const [saving, setSaving] = useState<{ id: string; target: Status } | null>(null);
  const { proof, take, cancel } = useProof();
  const [toast, setToast] = useState<ToastText>(null);
  const [error, setError] = useState(false);
  const { unsent, refused, count, show } = useQueue(saved.username);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void onRefresh(); }, RETRY_MS); return () => clearInterval(t); }, [onRefresh]);

  const rounds = saved.rounds.map((r) => withQueue(r, unsent));
  const open = rounds.filter((r) => nextDelivery(r).kind !== "done");
  const view = rounds.find((r) => r.round_id === params.get("round")) ?? open.at(-1) ?? rounds[0];
  const select = (id: string) => setParams({ round: id }, { replace: true });
  const other = open.findLast((r) => r.round_id !== view.round_id);
  const change = async (item: DeliveryItem, target: Status, photo?: Photo) => {
    if (saving) return;
    setSaving({ id: item.id, target }); setError(false);
    select(view.round_id);   // stay on this round when it is finished, until Done
    try { show(await enqueue(saved.username, item, target, photo)); setToast(waitingToast(item, target)); } catch { setError(true); }
    setSaving(null); cancel();
  };
  return (
    <Shell session={saved} onSignOut={onSignOut} queued={count} onSync={() => void onRefresh()}
      status={<StatusDot tone="amber" className="text-left">Offline · saved route from {clock(new Date(saved.saved_at))}{queuedText(count)}</StatusDot>}>
      <Toast toast={toast} />
      <DeliveryView view={view} onDone={other && (() => select(other.round_id))} actions={{ saving, proof, waiting: new Set(unsent.map((c) => c.order_id)), change: (i, t, p) => void change(i, t, p), take, cancel }}
        notices={<div className="mt-3 empty:hidden">
          {open.length > 1 && <RoundSelect value={view.round_id} onChange={select} rounds={rounds.filter((r) => open.includes(r) || r === view).reverse()
            .map((r) => ({ id: r.round_id, created_at: r.created_at, left: r.sequence.flatMap((s) => s.orders).length + r.unsequenced.length + r.postponed.length }))} />}
          {error && <p role="alert"><StatusDot tone="red">Not saved on this phone. Try again.</StatusDot></p>}
          <NotSaved refused={refused} view={view} onRetry={(i, t, p) => void change(i, t, p)} onDismiss={(c) => { update((q) => q.filter((o) => o.op_id !== c.op_id)).then(show, () => undefined); }} />
        </div>} />
    </Shell>
  );
}
