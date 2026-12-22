// PROTOTYPE ONLY. Rider screen sample, Notion-mobile style: "where do I go next?" The next stop is the whole page; the full route
// is one collapsed line below. Call and Navigate use the production link builders. Completed and Customer unavailable change
// this screen's state only.
import { useState } from "react";
import type { Status } from "../api";
import { UpdateBannerView } from "../components/UpdateBanner";
import { directionsLink, telLink } from "../links";
import { StatusDot } from "./parts";

export type Stop = { seq: number; code: string; name: string; product: string; contact: string; note: string | null; location: { lat: number; lng: number }; status: Status };
const stop = (seq: number, name: string, status: Status = "Pending"): Stop => ({
  seq, code: `RW-${2000 + seq}`, name, product: `Synthetic parcel ${seq}`, contact: `90000000${String(seq).padStart(2, "0")}`,
  note: seq === 2 ? "Ring twice" : null, location: { lat: 28.6889 + seq / 1000, lng: 77.2113 + seq / 1000 }, status,
});
export const STOPS: Stop[] = [stop(1, "Anil Sample", "Completed"), stop(2, "Bhavna Sample"), stop(3, "Chirag Sample"), stop(4, "Divya Sample"), stop(5, "Esha Sample", "Postponed")];

export const nextStop = (stops: Stop[]) => stops.find((s) => s.status === "Pending");
export const setStatus = (stops: Stop[], code: string, status: Status) => stops.map((s) => (s.code === code ? { ...s, status } : s));

const big = "flex min-h-14 items-center justify-center rounded-xl text-lg font-semibold";
const MARK: Record<Status, string> = { Pending: "", Completed: "text-emerald-800", Postponed: "text-amber-900" };

export default function RiderSample({ banner, offline }: { banner: boolean; offline: boolean }) {
  const [stops, setStops] = useState(STOPS);
  const next = nextStop(stops);
  const call = next ? telLink(next.contact) : null;
  const nav = next ? directionsLink(next.location) : null;
  const left = stops.filter((s) => s.status === "Pending").length;
  const change = (code: string, status: Status) => setStops((x) => setStatus(x, code, status));
  return (
    <div className="mx-auto max-w-md px-5 pb-10 pt-5">
      <p className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 text-sm text-slate-500">
        <span>{left} {left === 1 ? "stop" : "stops"} left</span>
        {offline && <StatusDot tone="warn">Offline · saved route from 09:30</StatusDot>}
      </p>

      {next && call && nav ? (
        <section aria-labelledby="next-name" className="mt-6" data-testid="next-customer" data-order={next.code}>
          <p className="text-base font-medium text-slate-500">Stop {next.seq} · Next</p>
          <h1 id="next-name" className="mt-1 text-3xl font-bold leading-tight tracking-tight" data-testid="next-name">{next.name}</h1>
          <p className="mt-2 text-lg">{next.product}</p>
          <p className="mt-1 text-base text-slate-500">{next.code}{next.note && ` · ${next.note}`}</p>
          <div className="mt-6 space-y-3">
            {nav.href
              ? <a href={nav.href} target="_blank" rel="noreferrer" className={`${big} bg-brand-600 text-white hover:bg-brand-700`} data-testid="next-navigate" aria-label={`Navigate to ${next.name} in Google Maps`}>Navigate</a>
              : <p role="alert" className="text-base text-red-800">Navigation unavailable: {nav.issue}</p>}
            <div className="grid grid-cols-2 gap-3">
              {call.href
                ? <a href={call.href} className={`${big} border border-slate-300 bg-white hover:bg-slate-100`} data-testid="next-call" aria-label={`Call ${next.name}`}>Call</a>
                : <p role="alert" className="col-span-1 self-center text-base text-red-800">Calling unavailable: {call.issue}</p>}
              <button type="button" className={`${big} border border-emerald-700 bg-white text-emerald-800 hover:bg-emerald-50`} data-testid="next-completed"
                aria-label={`Mark ${next.code} completed`} onClick={() => change(next.code, "Completed")}>Completed</button>
            </div>
            <button type="button" className="flex min-h-12 w-full items-center justify-center text-base font-medium text-slate-600 hover:text-slate-900" data-testid="next-unavailable"
              aria-label={`Customer unavailable: postpone ${next.code}`} onClick={() => change(next.code, "Postponed")}>Customer unavailable</button>
          </div>
        </section>
      ) : (
        <section className="mt-6" data-testid="next-customer"><h1 className="text-3xl font-bold leading-tight tracking-tight">No stops left</h1></section>
      )}

      <details className="group mt-8 border-t border-slate-200">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 text-lg font-semibold marker:hidden">
          <span aria-hidden="true" className="text-slate-400 transition-transform group-open:rotate-90">›</span>Full route · {stops.length} stops
        </summary>
        <ol className="divide-y divide-slate-200 border-t border-slate-200" data-testid="route-list">
          {stops.map((s) => (
            <li key={s.code} className="flex min-h-14 items-center gap-3 py-2">
              <span className="w-16 shrink-0 text-base text-slate-500">Stop {s.seq}</span>
              <span className={`min-w-0 flex-1 truncate text-base ${s === next ? "font-bold" : ""}`}>{s.name}</span>
              {s.status === "Postponed"
                ? <button type="button" className="min-h-11 shrink-0 px-2 text-base font-medium text-amber-900 underline" onClick={() => change(s.code, "Pending")} aria-label={`Postponed: return ${s.code} to Pending`}>Return to pending</button>
                : <span className={`shrink-0 text-base ${MARK[s.status]}`}>{s.status === "Completed" ? "Completed" : s === next ? "Next" : ""}</span>}
            </li>
          ))}
        </ol>
      </details>

      {/* Bottom space is reserved only while the banner shows (the same fix as the production update-banner change). */}
      <div data-testid="rider-body" className={banner ? "pb-28" : ""} aria-hidden="true" />
      {banner && <UpdateBannerView apply={() => undefined} />}
    </div>
  );
}
