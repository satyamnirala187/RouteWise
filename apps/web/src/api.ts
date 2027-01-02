// Thin API client. The session cookie is HttpOnly and handled by the browser; this module
// only keeps the per-session CSRF token in memory and sends it on every mutating request.
// Customer data is stored only in the rider's saved route (offline/snapshot.ts), which this module deletes on log-in, log-out and deactivation.

import { deleteRoute, logoutPending, setLogoutPending } from "./offline/snapshot";

export type Role = "admin" | "rider";
export interface SessionInfo {
  username: string;
  role: Role;
  rider_name: string | null;
  csrf_token: string;
  must_change_password: boolean;   // a temporary password: the API refuses everything else until it is replaced
  online: boolean | null;          // a rider's own switch: only an Online rider is offered a round
  push_key: string | null;         // what a rider's browser needs to ask for notifications
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public detail?: unknown) {
    super(message);
  }
  /** Machine-readable code of a structured error (e.g. "NOT_READY", "configuration_changed"). */
  get code(): string | undefined {
    const d = this.detail as { code?: unknown } | undefined;
    return d && typeof d === "object" && typeof d.code === "string" ? d.code : undefined;
  }
  /** Order codes / rider names a structured error refers to (never coordinates). */
  get details(): string[] {
    const d = this.detail as { details?: unknown; issues?: { reason?: string }[] } | undefined;
    if (d && typeof d === "object") {
      if (Array.isArray(d.details)) return d.details.map(String);
      if (Array.isArray(d.issues)) return d.issues.map((i) => String(i.reason ?? ""));
    }
    return [];
  }
}

/** True only when the API itself answered and rejected the request: a 4xx with the server's own JSON explanation
 * (a 408 is a timeout, not a verdict). Then nothing was changed. Everything else leaves the outcome UNKNOWN, because
 * the change may already be committed: no answer (a network failure), an unreadable answer, or a server error.
 * A caller must not claim "nothing was changed" unless this is true, and must not retry on its own. */
export function isDefiniteRefusal(e: unknown): boolean {
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.detail !== undefined;
}

let csrfToken: string | null = null;
export const setCsrfToken = (token: string | null) => { csrfToken = token; };

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function messageFrom(detail: unknown, status: number): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return "Some fields are invalid.";
  if (detail && typeof detail === "object" && "file_errors" in detail) {
    return (detail as { file_errors: string[] }).file_errors.join(" ");
  }
  if (detail && typeof detail === "object" && typeof (detail as { message?: unknown }).message === "string") {
    return (detail as { message: string }).message;
  }
  return status === 401 ? "Please sign in again." : `Request failed (${status}).`;
}

export async function api<T>(path: string, opts: { method?: string; json?: unknown; form?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form;
  }
  if (MUTATING.has(method) && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  // A read that gets no answer (a phone between two cells) must end, or whoever waits for it never asks again.
  const limit = method === "GET" ? AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS) : undefined;
  const signal = limit && opts.signal ? AbortSignal.any([limit, opts.signal]) : limit ?? opts.signal;
  const res = await fetch(path, { method, headers, body, credentials: "same-origin", cache: "no-store", signal });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const error = new ApiError(res.status, messageFrom(data?.detail, res.status), data?.detail);
    if (error.code === "account_disabled") deleteRoute();
    throw error;
  }
  return data as T;
}

export const SESSION_CHECK_TIMEOUT_MS = 10_000;

/** The signed-in session, or null ONLY when the server answered 401 (a confirmed sign-out). No answer (network failure,
 * timeout), an unreadable answer or a server error is thrown: the caller cannot tell, and must not treat it as signed out.
 * `signal` lets the caller drop a superseded check; the timeout ends a hung one. */
export async function loadSession(signal?: AbortSignal): Promise<SessionInfo | null> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), SESSION_CHECK_TIMEOUT_MS);
  const cancel = () => timeout.abort();
  signal?.addEventListener("abort", cancel);
  try {
    const s = await api<SessionInfo>("/api/auth/session", { signal: timeout.signal });
    setCsrfToken(s.csrf_token);
    if (logoutPending()) { await logout(); return null; }   // they logged out without a connection: finish that first
    return s;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      setCsrfToken(null);
      return null;
    }
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function login(username: string, password: string): Promise<SessionInfo> {
  await api("/api/auth/login", { method: "POST", json: { username, password } });
  deleteRoute();   // whoever used this phone before
  setLogoutPending(false);
  const s = await loadSession();
  if (!s) throw new ApiError(401, "Sign-in failed");
  return s;
}

export async function replaceTemporaryPassword(password: string): Promise<SessionInfo> {
  await api("/api/auth/password", { method: "POST", json: { password } });
  const s = await loadSession();   // a new session, with its own CSRF token
  if (!s) throw new ApiError(401, "Please sign in again.");
  return s;
}

export async function logout(): Promise<void> {
  deleteRoute();
  setLogoutPending(true);
  try {
    await api("/api/auth/logout", { method: "POST", signal: AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS) });
    setLogoutPending(false);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) setLogoutPending(false);   // already signed out
    throw e;
  } finally {
    setCsrfToken(null);
  }
}

// ---- domain types
/** Where a round's goods are kept. A round has one place, and its riders deliver from that one only. */
export type GoodsPlace = "A" | "B";
export const GOODS_PLACES: GoodsPlace[] = ["A", "B"];
export const goods = (o: { product: string; quantity: number | null }) => (o.quantity ? `${o.product} × ${o.quantity}` : o.product);
/** A rider's answer to being added to a round. */
export type Offer = "open" | "accepted" | "rejected";
/** When and where a delivery photo was taken, as the phone said. The photo itself: `/api/admin/orders/{id}/photo`. */
export interface PhotoInfo { time: string; lat: number | null; lng: number | null; accuracy_m: number | null; }
export type Status = "Pending" | "Postponed" | "Completed";
/** What the admin sees and sets. A rider never sees a closed (Not delivered) order. */
export type AdminStatus = Status | "Not delivered";
export const STATUSES: AdminStatus[] = ["Pending", "Postponed", "Completed", "Not delivered"];

export interface LocationInfo {
  state: "resolved" | "needs_correction";
  lat: number | null;
  lng: number | null;
  source: string | null;
  note: string | null;
  in_service_area: boolean | null;
}

export interface AdminOrder {
  id: string;
  order_code: string;
  round_id: string;
  source_row: number;
  customer_name: string;
  product: string;
  quantity: number | null;   // null: imported before quantities existed
  contact: string;
  instructions: string | null;
  location_link: string;
  location: LocationInfo;
  status: AdminStatus;
  not_delivered_reason: string | null;
  version: number;
  warning?: string;
  // Phase 2B planning inputs and current owner (no planning screens yet; 2C)
  planning: { locked_rider_id: string | null; first_priority: boolean; assigned_rider_id: string | null };
  // 4C: the order's admin-confirmed stop group (order codes only), and other orders of the round with the
  // identical pin (a suggestion, never an action).
  stop_group: StopGroupInfo | null;
  same_pin_as: string[];
  // 4C: set on the response of a pin edit that took the order out of its group.
  stop_group_notice?: string;
  stop_group_freed?: string[];
}
export interface StopGroupInfo { id: string; size: number; members: string[]; }
export interface StopGroupOrderRef { id: string; order_code: string; status: AdminStatus; version: number; }
/** `GET /api/admin/rounds/{id}/stop-groups` (4C): existing groups and same-pin suggestions. */
export interface StopGroupOverview {
  groups: { id: string; orders: StopGroupOrderRef[] }[];
  suggestions: { orders: (StopGroupOrderRef & { stop_group: string | null })[] }[];
}

export interface HistoryRound { id: string; label: string; orders: number; completed: number; not_delivered: number; }
export interface HistoryDelivery { id: string; time: string | null; customer: string; rider: string | null; status: AdminStatus; reason: string | null; photo: PhotoInfo | null; }
export interface HistoryDetail { round: HistoryRound; truncated: boolean; rows: HistoryDelivery[]; }
export interface RoundSummary { id: string; name: string; label: string; created_at: string; place: GoodsPlace | null; orders: number; needs_pin: number; }
export type LiveAttentionCode = "stale_route" | "run_failed" | "endpoint_outdated" | "postponed";
export interface LiveRound {
  generated_at: string; round: { id: string; label: string };
  totals: { orders: number; completed: number; pending: number; not_delivered: number };
  riders: { id: string; name: string; done: number; total: number; state: "idle" | "delivering" | "complete"; picked_up: string | null }[];
  attention: { code: LiveAttentionCode; rider: string | null; count: number | null }[];
  photos: { id: string; order_code: string; rider: string; photo: PhotoInfo }[];   // newest first
}
export interface ConfigurationBlocker { code: string; reason: string; rider_id?: string; rider?: string; }
export type Mode = "equal" | "smart" | "manual";
export interface PlanningLimits { max_pending_orders: number; max_riders: number; max_locations: number; solve_seconds: number; }
export interface Readiness {
  ready: boolean;                // orders and rider setup both ready for planning
  orders: number;
  orders_ready: boolean;         // every order has a valid pin
  blockers: { order_code: string; reason: string }[];  // order-location blockers (Phase 1)
  configuration_blockers: ConfigurationBlocker[];      // riders, depots, destinations, confirmations (Phase 2A)
  riders: { participating: number; confirmed: number };
  input_version: number;
  mode: Mode;                    // Phase 2C: shown on the planning screen
  pending_orders: number;
  planning_limits: PlanningLimits;
}

// ---- Phase 2: Office/Warehouse, riders, round setup, destinations (2A contracts)
export type Vehicle = "scooter" | "bike";
export type DepotKind = "office" | "warehouse";
export type DestinationKind = "office" | "warehouse" | "home" | "last_stop" | "custom";
export const DEPOT_KINDS: DepotKind[] = ["office", "warehouse"];
export const DESTINATION_KINDS: DestinationKind[] = ["office", "warehouse", "home", "last_stop", "custom"];
export const PRIVATE_KINDS: DestinationKind[] = ["home", "custom"];
export const KIND_LABEL: Record<DestinationKind, string> = {
  office: "Office", warehouse: "Warehouse", home: "Home", last_stop: "Last stop", custom: "Custom",
};
export const VEHICLE_LABEL: Record<Vehicle, string> = { scooter: "Scooter", bike: "Motorbike" };

export interface Depot {
  kind: DepotKind; label: string; lat: number; lng: number; version: number; updated_at: string;
  in_service_area: boolean; confirmations_invalidated?: number;
}
export type Depots = Record<DepotKind, Depot | null>;
export interface RiderProfile {
  id: string; username: string; display_name: string; default_vehicle: Vehicle | null; place: GoodsPlace | null; online: boolean; account_active: boolean; version: number;
}
export interface AdminAccount { id: string; username: string; account_active: boolean; temporary_password: boolean; }
export type ConfirmationState = "confirmed" | "not_confirmed" | "outdated";
export interface Confirmation { state: ConfirmationState; confirmed_version: number | null; confirmed_at: string | null; }
export interface SetupIssue { code: string; reason: string; }
/** Admin view of one rider in a round: destination kind only, never Home/Custom coordinates. */
export interface RoundRider {
  rider_id: string; display_name: string; username: string; account_active: boolean; participating: boolean; offer: Offer;
  vehicle: Vehicle; capacity: number; start: DepotKind; destination: { kind: DestinationKind } | null;
  config_version: number; confirmation: Confirmation; issues: SetupIssue[];
}
export interface Place { set: boolean; label: string | null; lat: number | null; lng: number | null; }
/** The rider's own setup (includes their own Home/Custom coordinates; shown only to them). */
export interface RiderSetup {
  round_id: string; round_name: string; config_version: number; vehicle: Vehicle; capacity: number;
  start: { kind: DepotKind } & Place;
  destination: ({ kind: DestinationKind; open_route?: boolean } & Partial<Place>) | null;
  confirmation: Confirmation; issues: SetupIssue[];
}

// ---- Phase 2B: runs and versioned plans
export type RunState = "queued" | "running" | "succeeded" | "failed" | "stale" | "interrupted";
export const TERMINAL_RUN_STATES: RunState[] = ["succeeded", "failed", "stale", "interrupted"];
export interface PlanningRun {
  id: string; round_id: string; state: RunState; mode: Mode; input_version: number;
  requested_at: string; started_at: string | null; finished_at: string | null;
  error: { code: string; message: string; details: string[] } | null;
  plan_version: number | null; timings: Record<string, number> | null;
}
export interface PlanOrderRef { id: string; order_code: string; }
export interface PlanRoute {
  rider_id: string; rider: string | null; vehicle: Vehicle; profile: string; capacity: number;
  start: DepotKind; destination: DestinationKind; open_route: boolean;
  road_distance_m: number; road_duration_s: number;
  stops: { seq: number; orders: PlanOrderRef[] }[]; postponed: PlanOrderRef[]; completed: PlanOrderRef[];
  // 4B: the rider's effective route for the current plan (null for superseded plans).
  rider_route: {
    revision: { number: number; trigger: "rider_request" | "endpoint_change"; origin_kind: OriginKind;
                origin_order_code: string | null; created_at: string } | null;
    destination: DestinationKind; open_route: boolean; road_distance_m: number; road_duration_s: number;
    stops: { seq: number; orders: PlanOrderRef[] }[]; awaiting_recalculation: "destination_changed" | null;
  } | null;
}
export interface Provenance {
  provider?: string; real_road?: boolean; recorded?: boolean; profile?: string; requested_at?: string;
  notes?: string; solver_status?: string; solver_strategy?: string; [k: string]: unknown;
}
export interface Plan {
  id: string; round_id: string; version: number; is_current: boolean; input_version: number;
  out_of_date: boolean;           // the saved routes are no longer usable (3B: not set by riders' delivery progress)
  issued_at: string | null;       // M5: when the round's routes were first issued; null = riders see no route
  progress_since_plan: boolean;   // only riders' delivery progress since the plan; the remaining sequence is valid
  unplanned_pending: string[];    // Pending orders the current plan does not route (e.g. returned from Postponed)
  mode: Mode; created_at: string; run_id: string; superseded_at: string | null; distance_label: string;
  provenance: Provenance; warnings: string[];
  summary: {
    planned_orders: number; postponed_held: number; completed_held: number;
    completed_without_owner?: string[]; completed_owner_not_participating?: string[];
    ownership_changes: { order_code: string; from_rider: string | null; to_rider: string | null }[];
    total_road_distance_m: number; total_road_duration_s: number;
    rider_revisions_superseded?: string[];  // 4B: riders whose own recalculated route this plan replaced
  };
  routes: PlanRoute[]; attribution: string;
}
export interface PlanVersion {
  version: number; is_current: boolean; out_of_date: boolean; progress_since_plan: boolean; mode: Mode; created_at: string;
  superseded_at: string | null; total_road_distance_m: number | null; planned_orders: number | null;
}

/** `POST .../optimize` refused with PINS_FAR_FROM_ROAD (M5): sent back unchanged when the admin plans anyway. */
export interface FarPin { id: string; version: number; order_code: string; distance_m: number; }
export const farPins = (e: ApiError) => (e.detail as { far_pins?: FarPin[] } | undefined)?.far_pins ?? [];
/** A row a partial import left out: its number and the reasons, never its values. */
export interface SkippedRow { row: number; reasons: string[]; }

export interface Issue { severity: "error" | "warning"; field: string | null; message: string; }
export interface PreviewRow {
  row: number;
  values: Record<string, string | null>;
  issues: Issue[];
  location: (LocationInfo & { note: string }) | null;
}
export interface ImportPreview {
  id: string;
  state: string;
  filename: string;
  expires_at: string;
  summary: {
    file_errors: string[];
    file_warnings: string[];
    header_row: number | null;
    mapping: Record<string, string>;
    ignored_columns: string[];
    total_rows: number;
    rows_with_errors: number;
    rows_with_warnings: number;
    needs_pin: number;
    can_commit: boolean;
  };
  rows: PreviewRow[];
}

/** Phase 3A delivery view (`/api/rider/delivery-rounds`, `/api/rider/rounds/{id}/deliveries`). */
export interface DeliveryRoundSummary {
  round_id: string; round_name: string; created_at: string; participating: boolean; confirmation: ConfirmationState | null;
  has_plan: boolean; orders: { pending: number; postponed: number; completed: number };
  offer: { place: GoodsPlace | null; start: DepotKind; vehicle: Vehicle; capacity: number } | null;   // set while the rider has not answered
}
export interface DeliveryItem {
  id: string; order_code: string; customer_name: string; product: string; quantity: number | null; contact: string;
  instructions: string | null; status: Status;
  version: number;  // sent back with a status update (3B)
  location: { lat: number; lng: number } | null;  // only a resolved pin inside the service area
  location_issue: string | null;
}
export interface DeliveryPlace { kind: DestinationKind; label: string | null; }
export interface DeliveryView {
  round_id: string; round_name: string; created_at: string; participating: boolean;
  setup: { start: DeliveryPlace; destination: DeliveryPlace | null; vehicle: Vehicle; confirmation: ConfirmationState;
           pickup: DeliveryPlace & { at: string | null } } | null;   // where this round's goods are, and when the rider took them
  plan: {
    version: number; is_current: true; created_at: string; out_of_date: boolean; progress_since_plan: boolean;
    superseded_versions: number;
    real_road: boolean; recorded: boolean;
    route: { vehicle: Vehicle; start: DeliveryPlace; destination: DeliveryPlace; open_route: boolean;
             road_distance_m: number; road_duration_s: number } | null;
    // 4B: the rider's effective route (their own recalculation, if any). `route` stays the admin plan's.
    rider_route: {
      revision: { number: number; trigger: "rider_request" | "endpoint_change"; origin_kind: OriginKind;
                  origin_order_code: string | null; created_at: string } | null;
      origin_label: string | null; vehicle: Vehicle; destination: DeliveryPlace; open_route: boolean;
      road_distance_m: number; road_duration_s: number; awaiting_recalculation: "destination_changed" | null;
    } | null;
  } | null;
  // 4C: a stop may hold several customers (a confirmed same-building group). `customers` counts this rider's
  // Pending customers at the stop now, `shared` says the stop belongs to a group, `location` is the one
  // validated pin of the whole stop. The screens for shared stops arrive in 4D.
  sequence: { seq: number; orders: DeliveryItem[]; customers: number; shared: boolean;
              location: { lat: number; lng: number } | null; location_issue: string | null }[];
  unsequenced: DeliveryItem[]; postponed: DeliveryItem[]; completed: DeliveryItem[];
  // 4B: what the rider may choose for their own reroute (the screens arrive in 4D).
  reroute: {
    available: boolean; blocked: { code: string; message: string } | null; in_progress_run_id: string | null;
    last_completed_stop: { order_id: string; order_code: string; customer_name: string; label: string } | null;
    configured_start_allowed: boolean; gps_limits: { max_accuracy_m: number; max_age_s: number };
  } | null;
}
export type OriginKind = "current_position" | "last_completed_stop" | "configured_start";
/** `POST /api/rider/orders/{id}/status` (3B). A change the server already had (2B) comes back without order and view. */
export interface StatusResult { changed: boolean; version: number; order: DeliveryItem | null; view: DeliveryView | null; }
