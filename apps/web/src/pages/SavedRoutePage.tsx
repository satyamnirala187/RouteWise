import { useState } from "react";
import { useSearchParams } from "react-router";
import DeliveryView, { type StatusActions } from "../components/DeliveryView";
import Shell from "../components/Shell";
import type { SavedRoute } from "../offline/snapshot";
import { inputClass, outlinePill, StatusDot } from "../ui/primitives";
import { clock } from "./RiderPage";

// Status changes need the server until they can be queued (step 2B): the buttons stay in place, disabled.
const nothing = () => undefined;
const READ_ONLY: StatusActions = { saving: null, confirming: null, failed: null, blocked: true, change: nothing, confirm: nothing, retry: nothing };

/** The rider's saved route while the server cannot be reached. */
export default function SavedRoutePage({ saved, onRefresh, onSignOut }: { saved: SavedRoute; onRefresh: () => Promise<void>; onSignOut: () => void }) {
  const [params, setParams] = useSearchParams();
  const [checking, setChecking] = useState(false);
  const view = saved.rounds.find((r) => r.round_id === params.get("round")) ?? saved.rounds[0];
  return (
    <Shell session={saved} onSignOut={onSignOut} status={<StatusDot tone="amber" className="text-left">Offline · saved route from {clock(new Date(saved.saved_at))}</StatusDot>}>
      <DeliveryView view={view} actions={READ_ONLY} />
      <div className="mt-6 flex items-end justify-end gap-2">
        {saved.rounds.length > 1 && (
          <label className="min-w-0 flex-1 font-bold">Round
            <select className={`${inputClass} mt-1`} value={view.round_id} onChange={(e) => setParams({ round: e.target.value })}>
              {saved.rounds.map((r) => <option key={r.round_id} value={r.round_id}>{r.round_name}</option>)}
            </select>
          </label>
        )}
        <button type="button" className={outlinePill} disabled={checking} onClick={() => { setChecking(true); void onRefresh().finally(() => setChecking(false)); }}>Refresh</button>
      </div>
    </Shell>
  );
}
