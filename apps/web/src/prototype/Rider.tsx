// PROTOTYPE ONLY. The rider screen (HANDOVER.md 6.8 to 6.12): one stop at a time, mobile first, no phone frame. Action order is fixed:
// Navigate, then Call + Completed, then the quiet Customer unavailable. Completed and Postponed change the shared prototype state,
// so Live follows them. Offline actions are queued (counted) and "sync" when the prototype goes back online.
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { UpdateBannerView } from "../components/UpdateBanner";
import { directionsLink, telLink } from "../links";
import { doneCount, maskPhone, nextStop, routeOf, setStatus, type Ctx, type RiderName } from "./model";
import { blackPill, Logo, StatusDot, Track } from "./parts";

const big = "flex min-h-14 items-center justify-center rounded-full border-2 text-lg font-extrabold";
const clock = () => new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

export default function Rider({ s, update, offline, banner, queued, onQueue }: Ctx & { offline: boolean; banner: boolean; queued: number; onQueue: () => void }) {
  const rider: RiderName = useSearchParams()[0].get("rider") === "Rohan" ? "Rohan" : "Asha";
  const stops = routeOf(s, rider), next = nextStop(stops), done = doneCount(stops);
  const [toast, setToast] = useState(""), timer = useRef<number>(0);
  const say = (t: string) => { setToast(t); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(""), 2600); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (id: string, status: "Completed" | "Postponed", text: string) => { update((x) => setStatus(x, id, status, clock())); if (offline) onQueue(); say(text); };

  const call = next ? telLink(next.order.phone) : null, nav = next ? directionsLink({ lat: 28.69 + next.order.seq / 100, lng: 77.21 + next.order.seq / 100 }) : null;
  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-1 flex-col px-5 pb-6 pt-5">
      <header className="flex items-start justify-between gap-3">
        <Logo className="text-[22px] leading-none" />
        <p className="max-w-[62%] text-right text-base leading-tight">
          {offline ? <StatusDot tone="amber" className="text-left">Offline · saved route from 09:30{queued > 0 ? ` · ${queued} queued` : ""}</StatusDot> : next ? <StatusDot tone="green">Online</StatusDot> : null}
        </p>
      </header>
      <p role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-24 z-30 flex justify-center px-5">
        {toast && <span className="rounded-full bg-rw-ink px-6 py-3 text-[17px] font-extrabold text-rw-paper">{toast}</span>}
      </p>

      {next && call && nav ? (
        <>
          <section aria-labelledby="stop-name" data-testid="next-customer" className="mt-8">
            <p className="text-[13px] font-extrabold uppercase tracking-[0.14em] text-rw-tealdark">{next.returning ? "Return stop" : `Next stop · ${done + 1} of ${stops.length}`}</p>
            <h1 id="stop-name" data-testid="next-name" className="mt-3 text-[38px] font-extrabold leading-[1.05] tracking-[-0.035em]">{next.order.name}</h1>
            <p className="mt-4 text-xl font-extrabold">{next.order.product}</p>
            <p className="mt-1 text-[17px] text-rw-muted">{next.order.area}</p>
            <p className="mt-1 text-base text-rw-muted">Phone {maskPhone(next.order.phone)}</p>
            {next.returning && <p className="mt-2"><StatusDot tone="amber">Postponed earlier</StatusDot></p>}
          </section>
          <div className="mt-auto pt-8">
            {nav.href
              ? <a href={nav.href} target="_blank" rel="noreferrer" onClick={() => say("Opening maps…")} data-testid="next-navigate" className={`${big} min-h-[58px] w-full border-rw-ink bg-rw-ink text-xl text-rw-paper`}>Navigate</a>
              : <p role="alert"><StatusDot tone="red">Navigation unavailable</StatusDot></p>}
            <div className="mt-3 grid grid-cols-[0.72fr_1fr] gap-3">
              {call.href
                ? <a href={call.href} onClick={() => say("Calling customer…")} data-testid="next-call" aria-label={`Call ${next.order.name}`} className={`${big} border-rw-ink bg-rw-paper text-rw-ink`}>Call</a>
                : <p role="alert"><StatusDot tone="red">Call unavailable</StatusDot></p>}
              <button type="button" data-testid="next-completed" onClick={() => change(next.order.id, "Completed", "Completed")} className={`${big} border-rw-tealdark/40 bg-rw-teal text-rw-ink`}>Completed</button>
            </div>
            <button type="button" data-testid="next-unavailable" disabled={next.returning} onClick={() => change(next.order.id, "Postponed", "Postponed · will return")}
              className="mt-2 flex min-h-12 w-full items-center justify-center text-[17px] font-bold text-rw-muted disabled:opacity-40">Customer unavailable</button>
          </div>
        </>
      ) : (
        <section data-testid="next-customer" className="mt-auto flex flex-1 flex-col items-center justify-center text-center">
          <span aria-hidden="true" className="grid size-[112px] place-items-center rounded-full border-2 border-rw-teal bg-rw-checkwash"><svg viewBox="0 0 48 48" className="size-[68px]"><path d="M9 25 L20 36 L40 10" fill="none" stroke="#0f766e" strokeWidth="6" /></svg></span>
          <h1 className="mt-8 text-[34px] font-extrabold tracking-[-0.035em]">{stops.length ? "Route complete" : "No route yet"}</h1>
          {stops.length > 0 && <p className="mt-2 text-xl font-bold text-rw-muted">{done} / {stops.length} delivered</p>}
          {stops.length > 0 && <button type="button" className={`${blackPill} mt-10 h-14 w-full text-lg`}>Done</button>}
        </section>
      )}

      {next && (
        <details className="group mt-5" data-testid="full-route">
          <summary className="list-none marker:hidden">
            <span className="flex min-h-11 cursor-pointer items-end justify-between"><span className="text-[17px] font-extrabold">Full route</span><span className="text-base font-bold text-rw-muted">{done} / {stops.length} done</span></span>
            <Track className="mt-1.5 h-2.5" fill="bg-rw-ink" value={done} max={stops.length} label="Stops completed" />
          </summary>
          <ol className="mt-3 divide-y divide-rw-divider">
            {stops.map((o) => (
              <li key={o.id} className="flex min-h-12 items-center gap-3 py-2 text-[17px]">
                <span className="w-6 font-bold text-rw-muted">{o.seq}</span><span className={`min-w-0 flex-1 truncate ${o.id === next.order.id ? "font-extrabold" : "font-bold"}`}>{o.name}</span>
                {o.status === "Completed" ? <StatusDot tone="green">Completed</StatusDot> : o.status === "Postponed" ? <StatusDot tone="amber">Postponed</StatusDot> : o.id === next.order.id ? <StatusDot tone="blue">Next</StatusDot> : null}
              </li>
            ))}
          </ol>
        </details>
      )}
      {!next && stops.length > 0 && <div className="sr-only"><Track value={done} max={stops.length} label="Stops completed" /></div>}
      <div data-testid="rider-body" className={banner ? "pb-28" : ""} aria-hidden="true" />
      {banner && <UpdateBannerView apply={() => undefined} />}
    </div>
  );
}
