// Step 4D: the rider's own "Recalculate my route". Pure helpers for the screen: the one-shot device
// position read, the request bodies, and the wording of every refusal and run outcome.
//
// Privacy: a device position is read only when the rider taps the location action, once
// (`getCurrentPosition`, never `watchPosition`), with `maximumAge: 0` so an old fix is never reused. It
// exists only as a local value between the read and the request: it is never put into React state,
// storage, a URL, a log or an error message. The server applies its own limits again.

import type { ApiError, DeliveryView, OriginKind } from "./api";

export type RerouteOptions = NonNullable<DeliveryView["reroute"]>;
export type GpsLimits = RerouteOptions["gps_limits"];

export interface Fix { lat: number; lng: number; accuracy_m: number; age_s: number }

export type PositionProblem = "insecure" | "blocked" | "unsupported" | "denied" | "unavailable" | "timeout" | "inaccurate" | "stale" | "invalid";

export class PositionError extends Error {
  constructor(readonly problem: PositionProblem, message: string) { super(message); this.name = "PositionError"; }
}

export const GPS_TIMEOUT_MS = 15_000;

/** What the rider is told for each reason a device position cannot be used (no coordinates ever). */
export const POSITION_TEXT: Record<PositionProblem, string> = {
  insecure: "Location needs a secure connection",
  blocked: "Location is blocked by this page",
  unsupported: "This browser has no location",
  denied: "Location is not allowed",
  unavailable: "No GPS position",
  timeout: "No GPS position",
  inaccurate: "GPS not accurate enough",
  stale: "GPS position too old",
  invalid: "No usable GPS position",
};

type PolicyApi = { allowsFeature(feature: string): boolean };
type PolicyDoc = { permissionsPolicy?: PolicyApi; featurePolicy?: PolicyApi };

/** True only when this document's own Permissions-Policy forbids location. Chrome reports it (`permissionsPolicy`, formerly
 * `featurePolicy`); a browser that does not is treated as "not known to be blocked", and its refusal reads as `denied`. */
export function policyBlocksLocation(doc: PolicyDoc = document as PolicyDoc): boolean {
  return (doc.permissionsPolicy ?? doc.featurePolicy)?.allowsFeature("geolocation") === false;
}

export function locationSupport(win: Pick<Window, "isSecureContext"> = window, nav: Pick<Navigator, "geolocation"> | object = navigator,
  doc: PolicyDoc = document as PolicyDoc): "ok" | "insecure" | "blocked" | "unsupported" {
  if (win.isSecureContext === false) return "insecure";   // checked first: browsers expose the API but refuse it here
  if (policyBlocksLocation(doc)) return "blocked";        // the page forbids it for itself: the rider was never asked
  return "geolocation" in nav && (nav as Navigator).geolocation ? "ok" : "unsupported";
}

export interface ReadOptions {
  signal: AbortSignal;
  win?: Pick<Window, "isSecureContext">;
  nav?: Pick<Navigator, "geolocation">;
  doc?: PolicyDoc;
  now?: () => number;
  timeoutMs?: number;
}

/** One fresh device position, requested now. Rejects with a PositionError (or an AbortError if cancelled) and
 * checks the limits the server published, so an unusable position is never sent. */
export function readCurrentPosition(limits: GpsLimits, opts: ReadOptions): Promise<Fix> {
  const nav = opts.nav ?? navigator;
  const support = locationSupport(opts.win ?? window, nav, opts.doc);
  if (support !== "ok") return Promise.reject(new PositionError(support, POSITION_TEXT[support]));
  const now = opts.now ?? Date.now;
  return new Promise<Fix>((resolve, reject) => {
    let settled = false;
    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      opts.signal.removeEventListener("abort", onAbort);
      run();
    };
    const onAbort = () => finish(() => reject(new DOMException("Cancelled", "AbortError")));
    if (opts.signal.aborted) return onAbort();
    opts.signal.addEventListener("abort", onAbort);
    nav.geolocation.getCurrentPosition(
      (pos) => finish(() => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        const age = Math.max(0, (now() - pos.timestamp) / 1000);
        if (![lat, lng, accuracy, age].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy < 0) {
          return reject(new PositionError("invalid", POSITION_TEXT.invalid));
        }
        if (accuracy > limits.max_accuracy_m) {
          return reject(new PositionError("inaccurate", `GPS only accurate to ${Math.round(accuracy)} m`));
        }
        if (age > limits.max_age_s) {
          return reject(new PositionError("stale", POSITION_TEXT.stale));
        }
        resolve({ lat, lng, accuracy_m: accuracy, age_s: age });
      }),
      (err) => finish(() => {
        const problem: PositionProblem = err.code === 1 ? "denied" : err.code === 3 ? "timeout" : "unavailable";
        reject(new PositionError(problem, POSITION_TEXT[problem]));
      }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: opts.timeoutMs ?? GPS_TIMEOUT_MS },
    );
  });
}

// ---------------------------------------------------------------- requests

export interface RerouteBody {
  origin: { kind: OriginKind; lat?: number; lng?: number; accuracy_m?: number; age_s?: number; order_id?: string };
  expected_plan_version: number;
  expected_revision: number;
}
export interface Expected { plan: number; revision: number }

export function originBody(kind: OriginKind, expected: Expected, extra: { fix?: Fix; orderId?: string } = {}): RerouteBody {
  const origin: RerouteBody["origin"] = { kind };
  if (kind === "current_position" && extra.fix) Object.assign(origin, extra.fix);
  if (kind === "last_completed_stop" && extra.orderId) origin.order_id = extra.orderId;
  return { origin, expected_plan_version: expected.plan, expected_revision: expected.revision };
}

/** The plan version and revision the rider is looking at; the server refuses the request if either has moved. */
export function expectedOf(view: DeliveryView): Expected | null {
  if (!view.plan) return null;
  return { plan: view.plan.version, revision: view.plan.rider_route?.revision?.number ?? 0 };
}

// ---------------------------------------------------------------- refusals (the POST was answered with a code)

export interface Refusal {
  text: string;
  /** Read the server state again so the screen shows what is true now (a refusal that depends on state). */
  reload: boolean;
  /** An existing own run to follow instead of starting another. */
  followRun?: string;
  /** The starting points may still be chosen (the refusal was about this one origin or a passing condition). */
  retry: boolean;
  tone: "warn" | "error";
}

/** Why a recalculation is refused because of the state of the round. Also shown next to the disabled button. */
export const STATE_TEXT: Record<string, string> = {
  ROUTE_CHANGED: "Your route changed. Try again",
  ORIGIN_CHANGED: "Your last stop changed. Try again",
  COMPLETED_STOP_AVAILABLE: "Start from your last stop",
  NO_COMPLETED_STOP: "No completed stop yet",
  ROUND_OUT_OF_DATE: "Waiting for a new plan",
  ROUND_REPLANNING: "Your admin is planning",
  NOT_CONFIRMED: "Confirm your destination first",
  NO_PLAN: "No route yet",
  NOT_IN_PLAN: "No route in this plan",
  ACCOUNT_INACTIVE: "Account not active",
  CONFIGURATION_NOT_READY: "Start or destination has no location",
  ORDERS_NOT_READY: "An order needs a pin from your admin",
};

/** A request the API answered with a refusal: nothing was started, so the previous route is untouched. */
export function describeRefusal(e: ApiError): Refusal {
  const code = e.code ?? "";
  if (code === "REROUTE_IN_PROGRESS") return { text: "Recalculating", reload: true, followRun: e.details[0], retry: false, tone: "warn" };
  if (code === "PLANNING_BUSY") return { text: "Busy. Try again", reload: false, retry: true, tone: "warn" };
  if (code === "POSITION_UNUSABLE") return { text: e.message, reload: false, retry: true, tone: "warn" };
  if (STATE_TEXT[code]) return { text: STATE_TEXT[code], reload: true, retry: false, tone: "warn" };
  if (code === "HELD_ORDERS_EXCEED_CAPACITY") return { text: "Too many orders for your capacity", reload: false, retry: true, tone: "warn" };
  return { text: "Not recalculated", reload: false, retry: true, tone: e.status >= 500 ? "error" : "warn" };
}

// ---------------------------------------------------------------- run outcomes (the run was read)

export interface RunSummary {
  state: "queued" | "running" | "succeeded" | "failed" | "stale" | "interrupted";
  error: { code: string; message: string; details: string[] } | null;
  revision: number | null;
  origin_kind: OriginKind | null;
}

const RUN_TEXT: Record<string, string> = {
  ROUTING_ENGINE_UNAVAILABLE: "Not recalculated. Try again",
  UNROUTABLE_ORIGIN: "No road near that start",
  UNROUTABLE_ENDPOINT: "No road to your destination",
  UNROUTABLE_LOCATION: "No road to a customer's pin",
  NO_FEASIBLE_PLAN: "No route fits your orders",
  INPUTS_CHANGED: "Something changed. Try again",
  ROUND_REPLANNED: "Your admin made a new plan",
};

export type Outcome =
  | { kind: "failed" | "stale" | "interrupted"; title: string; reload: boolean }
  | { kind: "succeeded" };

/** The words for a finished run that did not save a route. `reload`: the saved route may now be different
 * (a new admin plan), so the screen reads it again. */
export function describeRun(run: RunSummary): Outcome {
  if (run.state === "succeeded") return { kind: "succeeded" };
  return { kind: run.state === "failed" || run.state === "stale" ? run.state : "interrupted", title: RUN_TEXT[run.error?.code ?? ""] ?? "Not recalculated. Try again", reload: run.state !== "failed" };
}

// ---------------------------------------------------------------- identity: plan version AND revision

/** What a request or run is anchored to. Revision numbers restart for every admin plan, so a revision number alone never
 * identifies a route: the plan version it hangs off is part of its identity.
 * - `planVersion`: the plan the request was made against (`null` when not established);
 * - `revision`: the rider's revision number on that plan when the request was made (0 = the plan's own route);
 */
export interface Ctx { planVersion: number | null; revision: number }

export function ctxFromView(view: DeliveryView | null): Ctx {
  return { planVersion: view?.plan?.version ?? null, revision: view?.plan?.rider_route?.revision?.number ?? 0 };
}

export type Verdict =
  | { kind: "saved" }
  | { kind: "replaced" }                                             // an admin plan superseded the plan the request was made on
  | { kind: "newer" }                                                // same plan, a later revision than the finished run's
  | { kind: "not_shown" };                                            // the effective view does not show the saved route (yet)

/** Is the run's saved route what the effective delivery view shows? Both the plan version and the revision must agree. */
export function judgeSaved(ctx: Ctx, runRevision: number | null, view: DeliveryView): Verdict {
  const plan = view.plan;
  if (!plan) return { kind: "not_shown" };
  if (ctx.planVersion !== null && plan.version !== ctx.planVersion) return { kind: "replaced" };
  const rev = plan.rider_route?.revision ?? null;
  if (!rev || runRevision === null) return { kind: "not_shown" };
  if (rev.number === runRevision) return { kind: "saved" };
  if (rev.number > runRevision) return { kind: "newer" };
  return { kind: "not_shown" };
}

/** After an unanswered request: what the server state shows, judged against the plan and revision the request was made on. */
export type StateVerdict =
  | { kind: "replaced" }
  | { kind: "changed" }                                                // same plan, a different revision than before the request
  | { kind: "unchanged" }                                              // same plan, same revision, no run in progress
  | { kind: "unknown" };                                               // no plan to judge by

export function judgeState(ctx: Ctx, view: DeliveryView): StateVerdict {
  const plan = view.plan;
  if (!plan) return { kind: "unknown" };
  if (ctx.planVersion !== null && plan.version !== ctx.planVersion) return { kind: "replaced" };
  const rev = plan.rider_route?.revision ?? null;
  const number = rev?.number ?? 0;
  if (rev && number !== ctx.revision) return { kind: "changed" };
  return number === ctx.revision ? { kind: "unchanged" } : { kind: "unknown" };
}

export const isActive = (s: RunSummary["state"]) => s === "queued" || s === "running";

/** Pending orders the rider holds in the round (in the saved sequence or outside it). */
export function pendingCount(view: DeliveryView): number {
  return view.sequence.reduce((n, s) => n + s.orders.length, 0) + view.unsequenced.length;
}
