// PROTOTYPE ONLY. Rider alignment sample: the REAL DeliveryView (production wording and actions) fed synthetic data, with the next
// stop first. The real UpdateBanner is shown on demand so the overlap with the action buttons can be seen and measured.
import { useState } from "react";
import type { DeliveryItem, DeliveryView as View, Status } from "../api";
import DeliveryView, { type StatusActions } from "../components/DeliveryView";
import { UpdateBannerView } from "../components/UpdateBanner";
import { ProtoNote } from "./parts";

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
  const [banner, setBanner] = useState(false), [noDone, setNoDone] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">Rider screen sample</h1>
      <ProtoNote>This is the production delivery view with synthetic data; buttons change nothing. The next customer sits at the top, then the route, then the remaining stops.</ProtoNote>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={banner} onChange={(e) => setBanner(e.target.checked)} data-testid="show-banner" />Show the "update available" banner</label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={noDone} onChange={(e) => setNoDone(e.target.checked)} data-testid="hide-completed" />Hide completed (the last card then has action buttons)</label>
      {/* The bottom space is reserved only while the banner shows. This is the proposed fix; the production page does not reserve it yet. */}
      <div data-testid="rider-body" className={banner ? "pb-32" : ""}>
        <DeliveryView view={noDone ? { ...SAMPLE, completed: [] } : SAMPLE} actions={{ ...ACTIONS, confirming, confirm: setConfirming }} />
      </div>
      {banner && <UpdateBannerView apply={none} />}
    </div>
  );
}
