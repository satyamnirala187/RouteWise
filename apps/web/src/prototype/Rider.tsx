// PROTOTYPE ONLY. Rider alignment sample: "where do I go next?" The next customer is the dominant card (the REAL production
// panel, so wording and actions are the production ones); the rest of the route is collapsed. The full production delivery view
// (Route card, every stop) is one tap away for comparison. The real UpdateBanner can be shown to check it never covers an action.
import { useState } from "react";
import type { DeliveryItem, DeliveryView as View, Status } from "../api";
import DeliveryView, { NextCustomer, type StatusActions } from "../components/DeliveryView";
import { UpdateBannerView } from "../components/UpdateBanner";
import { More, ProtoNote } from "./parts";

const item = (n: number, name: string, status: Status = "Pending"): DeliveryItem => ({
  id: `d${n}`, order_code: `RW-${2000 + n}`, customer_name: name, product: `Synthetic parcel ${n}`, contact: `0000003 ${String(n).padStart(4, "0")}`, instructions: n === 2 ? "Ring twice (synthetic)." : null,
  status, version: 1, location: { lat: 28.6889 + n / 1000, lng: 77.2113 + n / 1000 }, location_issue: null,
});
const seq = (n: number, name: string) => ({ seq: n, orders: [item(n, name)], customers: 1, shared: false, location: { lat: 28.6889 + n / 1000, lng: 77.2113 + n / 1000 }, location_issue: null });
export const SAMPLE: View = {
  round_id: "proto", round_name: "Import 22 Dec 2026 — orders-sample.xlsx", participating: true,
  setup: { start: { kind: "office", label: "Office" }, destination: { kind: "home", label: null }, vehicle: "scooter", confirmation: "confirmed" },
  plan: { version: 1, is_current: true, created_at: "2026-12-22T09:30:00+05:30", out_of_date: false, progress_since_plan: true, superseded_versions: 0, real_road: true, recorded: false,
    route: { vehicle: "scooter", start: { kind: "office", label: "Office" }, destination: { kind: "home", label: null }, open_route: false, road_distance_m: 9800, road_duration_s: 2400 }, rider_route: null },
  sequence: [seq(2, "Bhavna Sample"), seq(3, "Chirag Sample"), seq(4, "Divya Sample")],
  unsequenced: [], postponed: [item(5, "Esha Sample", "Postponed")], completed: [item(1, "Anil Sample", "Completed")], reroute: null,
};
const none = () => undefined;
const ACTIONS: StatusActions = { saving: null, confirming: null, failed: null, change: none, confirm: none, retry: none };

export default function RiderSample() {
  const [banner, setBanner] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const actions = { ...ACTIONS, confirming, confirm: setConfirming };
  const rest = SAMPLE.sequence.slice(1);
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Where do I go next?</h1>
      <NextCustomer view={SAMPLE} actions={actions} />
      <More summary={`Remaining stops (${rest.length})`}>
        <ol className="divide-y divide-slate-200" data-testid="remaining-stops">
          {rest.map((st) => <li key={st.seq} className="flex min-h-12 items-center gap-3 py-2"><span className="w-14 shrink-0 font-semibold">Stop {st.seq}</span><span className="min-w-0 flex-1 truncate">{st.orders[0].customer_name}</span></li>)}
        </ol>
        <p className="py-1 text-slate-600">1 Postponed · 1 Completed</p>
      </More>
      <More summary="Full route and deliveries (production view)"><DeliveryView view={SAMPLE} actions={actions} /></More>
      <ProtoNote>Synthetic data; buttons change nothing. The panel above is the production next-customer panel.</ProtoNote>
      <label className="flex min-h-11 items-center gap-2 text-sm text-slate-600"><input type="checkbox" className="size-5" checked={banner} onChange={(e) => setBanner(e.target.checked)} data-testid="show-banner" />Show the "update available" banner</label>
      {/* Bottom space is reserved only while the banner shows (the same fix as the production update-banner change). */}
      <div data-testid="rider-body" className={banner ? "pb-28" : ""} aria-hidden="true" />
      {banner && <UpdateBannerView apply={none} />}
    </div>
  );
}
