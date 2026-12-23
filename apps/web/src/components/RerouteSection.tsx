import { KIND_LABEL, type DeliveryView } from "../api";
import { locationSupport, pendingCount, POSITION_TEXT, STATE_TEXT } from "../reroute";
import type { Reroute } from "../useReroute";
import { blackPill, outlinePill, StatusDot, type Tone } from "../ui/primitives";

// "Recalculate my route" (4D): a button and one short status. It re-orders only the rider's own remaining Pending deliveries.
// Nothing happens by itself, and every starting point is a button the rider taps; none is preselected or remembered.

const TONE: Record<"ok" | "warn" | "error", Tone> = { ok: "green", warn: "amber", error: "red" };

export default function RerouteSection({ view, rr, online }: { view: DeliveryView; rr: Reroute; online: boolean }) {
  const opts = view.reroute;
  const pending = pendingCount(view);
  if (!opts || !view.plan || (pending === 0 && !rr.busy && !rr.result)) return null;
  const support = locationSupport();
  const canChoose = rr.canStart && opts.available && pending > 0 && rr.unresolved === null;   // while the server state is not established, it is read before anything else is offered
  const last = opts.last_completed_stop;
  const start = view.setup?.start;
  const status: { tone: Tone; text: string } | null =
    rr.busy ? { tone: "blue", text: rr.phase === "locating" ? "Getting your location…" : "Recalculating…" }
    : rr.problem ? { tone: "red", text: rr.problem }
    : rr.unresolved ? { tone: "amber", text: rr.result?.title ?? "Not confirmed yet" }
    : opts.blocked ? { tone: "amber", text: STATE_TEXT[opts.blocked.code] ?? "Not available now" }
    : rr.result && rr.result.tone !== "ok" ? { tone: TONE[rr.result.tone], text: rr.result.title }
    : !online ? { tone: "amber", text: "Needs a connection" }
    : view.plan.rider_route?.awaiting_recalculation ? { tone: "amber", text: "Destination changed" }
    : rr.result ? { tone: "green", text: rr.result.title }
    : view.unsequenced.length > 0 ? { tone: "amber", text: view.unsequenced.length === 1 ? "1 order not in your route" : `${view.unsequenced.length} orders not in your route` }
    : null;

  return (
    <section id="reroute" aria-label="Recalculate my route" data-testid="reroute" data-phase={rr.phase} data-unresolved={rr.unresolved?.kind} aria-busy={rr.busy} className="grid gap-2">
      {status && <p role={status.tone === "red" ? "alert" : "status"} data-testid="reroute-status" data-tone={status.tone}><StatusDot tone={status.tone}>{status.text}</StatusDot></p>}
      {rr.phase === "locating" && <button type="button" className={outlinePill} onClick={rr.cancelLocating} data-testid="reroute-cancel">Cancel</button>}
      {rr.unresolved && !rr.busy && <button type="button" className={outlinePill} onClick={() => void rr.checkAgain()} disabled={!online} data-testid="reroute-check-again">Check again</button>}
      {rr.phase === "idle" && !rr.unresolved && pending > 0 && (
        <button type="button" className={outlinePill} onClick={rr.open} disabled={!canChoose} data-testid="reroute-open">Recalculate my route</button>
      )}
      {rr.phase === "choosing" && (
        <div className="grid gap-2" role="group" aria-labelledby="reroute-from" data-testid="reroute-choices" data-hold>
          <p id="reroute-from" className="text-lg font-extrabold">Start from</p>
          <button type="button" className={`${blackPill} min-h-12 disabled:opacity-40`} disabled={!canChoose || support !== "ok"} onClick={() => void rr.start("current_position")} data-testid="reroute-current">My current location</button>
          {support !== "ok" && <p data-testid="reroute-support" data-support={support}><StatusDot tone="amber">{POSITION_TEXT[support]}</StatusDot></p>}
          {last && <button type="button" className={outlinePill} disabled={!canChoose} onClick={() => void rr.start("last_completed_stop", last.order_id)} data-testid="reroute-last">My last stop: {last.customer_name}</button>}
          {opts.configured_start_allowed && <button type="button" className={outlinePill} disabled={!canChoose} onClick={() => void rr.start("configured_start")} data-testid="reroute-start">{start ? KIND_LABEL[start.kind] : "My start"}</button>}
          <button type="button" className="min-h-11 text-base font-bold text-rw-muted" onClick={rr.close} data-testid="reroute-close">Cancel</button>
        </div>
      )}
    </section>
  );
}
