import { KIND_LABEL, type DeliveryView } from "../api";
import { awaitingText, locationSupport, pendingCount, POSITION_TEXT } from "../reroute";
import type { Reroute } from "../useReroute";
import { blackPill, outlinePill, StatusDot, type Tone } from "../ui/primitives";

// Step 4D: "Recalculate my route", a section of its own (the Route card is not touched). It re-orders only the
// rider's own remaining Pending deliveries through the existing rider-only API. Nothing happens by itself:
// a postponed customer, a changed destination or an order outside the saved route only OFFER it. Every
// starting point is a button the rider taps; none is preselected, remembered or used as a silent fallback.

const optionButton = "flex min-h-14 w-full flex-col items-start justify-center rounded-[13px] border-2 border-rw-ink px-4 py-2 text-left disabled:opacity-40";
const black = `${blackPill} min-h-12 disabled:opacity-40`;
const TONE: Record<"ok" | "warn" | "error", Tone> = { ok: "green", warn: "amber", error: "red" };

const PROGRESS: Record<string, string> = {
  locating: "Getting your location… allow location access if your browser asks.",
  submitting: "Sending your request…",
  running: "Recalculating your route…",
  checking: "Checking your route on the server…",
  finishing: "Loading your new route…",
};

export default function RerouteSection({ view, rr, online, statusBusy, postponed, onKeep }: {
  view: DeliveryView; rr: Reroute; online: boolean; statusBusy: boolean;
  postponed: string | null;     // the order code just saved as Postponed (offer only, never automatic)
  onKeep: () => void;
}) {
  const opts = view.reroute;
  if (!opts || !view.plan) return null;
  const pending = pendingCount(view);
  const awaiting = awaitingText(view);
  const support = locationSupport();
  const blocked = opts.blocked;
  const readOnly = rr.unresolved !== null;   // the server state is not established: read it before offering another request (the message may be dismissed; this stays)
  const canChoose = rr.canStart && opts.available && pending > 0 && !readOnly;
  const start = view.setup?.start;
  const startName = start ? (start.label && start.label !== KIND_LABEL[start.kind] ? `${KIND_LABEL[start.kind]} (${start.label})` : KIND_LABEL[start.kind]) : "your configured start";
  const last = opts.last_completed_stop;

  return (
    <section id="reroute" className="rounded-[18px] border-2 border-rw-line bg-rw-card p-4 text-base" aria-labelledby="reroute-title" data-testid="reroute" data-phase={rr.phase} aria-busy={rr.busy}>
      <h2 id="reroute-title" className="text-xl font-extrabold tracking-[-0.03em]">Recalculate my route</h2>

      {postponed && rr.phase === "idle" && (
        <div className="mt-3" role="status" data-testid="reroute-cue-postponed">
          <StatusDot tone="amber">{postponed} postponed. Your saved order is unchanged.</StatusDot>
          <div className="mt-3 grid gap-2">
            <button type="button" className={black} onClick={rr.open} disabled={!canChoose} data-testid="reroute-recalculate">Recalculate my route</button>
            <button type="button" className={outlinePill} onClick={onKeep} data-testid="reroute-keep">Keep current order</button>
          </div>
        </div>
      )}
      {view.unsequenced.length > 0 && (
        <p className="mt-3" data-testid="reroute-cue-unsequenced">
          <StatusDot tone="amber">{view.unsequenced.length === 1 ? "1 Pending order is" : `${view.unsequenced.length} Pending orders are`} not in your saved route</StatusDot>
        </p>
      )}
      {awaiting && (
        <p className="mt-3" role="status" data-testid="reroute-cue-awaiting">
          <StatusDot tone="amber">{awaiting}{blocked?.code === "NOT_CONFIRMED" && " Confirm your setup first."}</StatusDot>
        </p>
      )}

      {blocked && (
        <p className="mt-3 text-rw-muted" data-testid="reroute-blocked" data-code={blocked.code}>{blocked.message}</p>
      )}
      {!blocked && pending === 0 && (
        <p className="mt-3 text-rw-muted" data-testid="reroute-nothing">You have no Pending deliveries to recalculate.</p>
      )}
      {!online && (
        <p className="mt-3" role="status" data-testid="reroute-offline"><StatusDot tone="amber">You are offline. Recalculating needs a connection.</StatusDot></p>
      )}

      {rr.busy && (
        <div className="mt-3" role="status" data-testid="reroute-progress" data-phase={rr.phase}>
          <p><StatusDot tone="blue">{PROGRESS[rr.phase]}</StatusDot></p>
          {rr.phase === "locating" && (
            <button type="button" className={`${outlinePill} mt-2`} onClick={rr.cancelLocating} data-testid="reroute-cancel">Cancel</button>
          )}
        </div>
      )}

      {rr.result && (
        <div className="mt-3" role={rr.result.tone === "error" ? "alert" : "status"} data-testid="reroute-result" data-tone={rr.result.tone}>
          <p><StatusDot tone={TONE[rr.result.tone]}>{rr.result.title}</StatusDot></p>
          <p className="mt-1 text-rw-muted">{rr.result.text}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {rr.unresolved && <CheckAgain rr={rr} online={online} />}
            <button type="button" className={outlinePill} onClick={rr.dismiss} disabled={rr.busy}>Dismiss</button>
          </div>
        </div>
      )}
      {!rr.result && rr.unresolved && !rr.busy && (
        <div className="mt-3" role="status" data-testid="reroute-unresolved" data-kind={rr.unresolved.kind}>
          <p><StatusDot tone="amber">Recalculation not confirmed. Your previous route is still shown.</StatusDot></p>
          <div className="mt-2"><CheckAgain rr={rr} online={online} /></div>
        </div>
      )}

      {rr.phase === "idle" && !postponed && !blocked && pending > 0 && !readOnly && (
        <button type="button" className={`${black} mt-3 w-full`} onClick={rr.open} disabled={!canChoose} data-testid="reroute-open">Recalculate</button>
      )}

      {rr.phase === "choosing" && !rr.busy && (
        <div className="mt-3 space-y-3" data-testid="reroute-choices">
          <p className="font-bold">Where should the new route start?</p>
          {rr.problem && <p role="alert" data-testid="reroute-problem"><StatusDot tone="red">{rr.problem}</StatusDot></p>}
          <button type="button" className={`${optionButton} bg-rw-ink text-rw-paper`} disabled={!canChoose || support !== "ok"}
            onClick={() => void rr.start("current_position")} data-testid="reroute-current">
            <span className="font-extrabold">Use my current location</span>
            <span className="text-sm font-normal">Used once, never stored</span>
          </button>
          {support !== "ok" && (
            <p className="text-rw-muted" data-testid="reroute-support" data-support={support}>{POSITION_TEXT[support]}</p>
          )}
          {last && (
            <button type="button" className={`${optionButton} bg-rw-paper`} disabled={!canChoose}
              onClick={() => void rr.start("last_completed_stop", last.order_id)} data-testid="reroute-last">
              <span className="font-extrabold">From my last completed stop: {last.order_code} ({last.customer_name})</span>
              <span className="text-sm font-normal text-rw-muted">Not your current position</span>
            </button>
          )}
          {opts.configured_start_allowed && (
            <button type="button" className={`${optionButton} bg-rw-paper`} disabled={!canChoose}
              onClick={() => void rr.start("configured_start")} data-testid="reroute-start">
              <span className="font-extrabold">From the {startName} (my configured start)</span>
              <span className="text-sm font-normal text-rw-muted">Not your current position</span>
            </button>
          )}
          <button type="button" className={outlinePill} onClick={rr.close} data-testid="reroute-close">Close</button>
        </div>
      )}
      {!canChoose && !rr.busy && rr.phase === "choosing" && statusBusy && (
        <p className="mt-2 text-rw-muted">Waiting for a status change to finish saving…</p>
      )}
    </section>
  );
}

/** The read-only follow-up for anything unresolved: it reads the server (never sends a recalculation). */
function CheckAgain({ rr, online }: { rr: Reroute; online: boolean }) {
  return (
    <button type="button" className={outlinePill} onClick={() => void rr.checkAgain()} disabled={!online || rr.busy} data-testid="reroute-check-again">
      {rr.unresolved?.kind === "run" ? "Check the recalculation again" : "Check my route again"}
    </button>
  );
}
