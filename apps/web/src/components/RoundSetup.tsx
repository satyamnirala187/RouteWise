import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, DEPOT_KINDS, VEHICLE_LABEL, type DepotKind, type GoodsPlace, type Readiness, type RiderProfile, type RoundRider, type Vehicle } from "../api";
import { blackPill, inputClass, outlinePill, quietButton, StatusDot } from "../ui/primitives";
import { useErrorHandler } from "../useRounds";
import { besidesDestination, ConfirmationStatus, destinationLabel, Message, Section, type Note } from "./ui";

const START_LABEL: Record<DepotKind, string> = { office: "Office", warehouse: "Warehouse" };
const label = "block text-base font-bold";
const field = `${inputClass} mt-1 font-normal`;

/** The riders of one round: participation, vehicle, capacity and start. Destinations are shown by kind and
 * confirmation state only; riders choose and confirm their own on their phone. */
export default function RoundSetup({ roundId, place, onPlan, onUnauthorized }: { roundId: string; place: GoodsPlace | null; onPlan: () => void; onUnauthorized: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const handle = useErrorHandler(onUnauthorized, setError, "Could not load the round setup.");
  const [riders, setRiders] = useState<RoundRider[] | null>(null);
  const [profiles, setProfiles] = useState<RiderProfile[]>([]);
  const [readiness, setReadiness] = useState<Readiness | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    Promise.all([
      api<RoundRider[]>(`/api/admin/rounds/${roundId}/riders`, { signal }),
      api<RiderProfile[]>("/api/admin/riders", { signal }),
      api<Readiness>(`/api/admin/rounds/${roundId}/readiness`, { signal }),
    ]).then(([rr, p, r]) => {
      if (signal?.aborted) return;
      setRiders(rr); setProfiles(p); setReadiness(r); setError(null);
    }).catch(handle);
  }, [roundId, handle]);
  useEffect(() => { const ac = new AbortController(); load(ac.signal); return () => ac.abort(); }, [load]);
  const reload = () => load();

  const inRound = new Set(riders?.map((r) => r.rider_id) ?? []);
  const addable = profiles.filter((p) => p.account_active && !inRound.has(p.id) && (!place || p.place === place));
  const participating = riders?.filter((r) => r.participating) ?? [];
  const others = riders?.filter((r) => !r.participating) ?? [];
  const blockers = readiness?.configuration_blockers.filter(besidesDestination).length ?? 0;
  const rows = (list: RoundRider[]) => (
    <ul className="divide-y divide-rw-divider">
      {list.map((r) => <RoundRiderRow key={r.rider_id} roundId={roundId} rider={r} onSaved={reload} onReload={reload} onUnauthorized={onUnauthorized} />)}
    </ul>
  );

  return (
    <div className="space-y-4">
      {error && <p role="alert"><StatusDot tone="red">{error}</StatusDot></p>}
      {readiness && (
        <div className="flex flex-wrap items-center gap-x-4">
          <p role="status" data-testid="setup-summary">
            <StatusDot tone={blockers === 0 ? "green" : "amber"}>
              {readiness.riders.participating} participating, {readiness.riders.confirmed} confirmed{blockers > 0 && `, ${blockers} to fix`}
            </StatusDot>
          </p>
          <button type="button" className={`${quietButton} -ml-3 underline sm:ml-auto`} onClick={onPlan}>Plan options</button>
        </div>
      )}
      {riders === null ? (!error && <p role="status" className="text-rw-muted">Loading…</p>) : (
        <>
          <Section title="Participating riders" testId="participating-riders">
            {participating.length === 0 ? <p className="text-rw-muted">No riders in this round.</p> : rows(participating)}
          </Section>
          {others.length > 0 && <Section title="Not participating" testId="removed-riders">{rows(others)}</Section>}
          <AddRider roundId={roundId} place={place} addable={addable} onAdded={reload} onUnauthorized={onUnauthorized} />
        </>
      )}
    </div>
  );
}

function RoundRiderRow({ roundId, rider, onSaved, onReload, onUnauthorized }: {
  roundId: string; rider: RoundRider; onSaved: () => void; onReload: () => void; onUnauthorized: () => void;
}) {
  const [vehicle, setVehicle] = useState<Vehicle>(rider.vehicle);
  const [capacity, setCapacity] = useState(String(rider.capacity));
  const [start, setStart] = useState<DepotKind>(rider.start);
  const [note, setNote] = useState<Note>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setVehicle(rider.vehicle); setCapacity(String(rider.capacity)); setStart(rider.start); }, [rider.config_version]);

  async function put(body: Record<string, unknown>, ok: string) {
    setBusy(true); setNote(null); setConflict(false);
    try {
      await api(`/api/admin/rounds/${roundId}/riders/${rider.rider_id}`, { method: "PUT", json: { version: rider.config_version, ...body } });
      setNote({ kind: "ok", text: ok });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      setConflict(err instanceof ApiError && err.status === 409);
      setNote({ kind: "error", text: err instanceof ApiError ? err.message : "Save failed." });
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const cap = Number(capacity);
    if (!Number.isInteger(cap) || cap < 1 || cap > 1000) return setNote({ kind: "error", text: "Capacity is a whole number of orders from 1 to 1000." });
    put({ vehicle, capacity: cap, start }, "Saved.");
  }

  const name = rider.display_name;
  const issues = rider.issues.filter(besidesDestination);
  return (
    <li className="py-4 first:pt-0 last:pb-0" data-testid="round-rider" data-rider={name}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto min-w-0 break-words text-[17px] font-extrabold">{name} <span className="font-normal text-rw-muted">({rider.username})</span></span>
        {rider.offer === "rejected" ? <StatusDot tone="red">Rejected</StatusDot>
          : rider.participating && (rider.offer === "open" ? <StatusDot tone="amber">Offered</StatusDot> : <ConfirmationStatus state={rider.confirmation.state} />)}
      </div>
      {rider.participating && (
        <p className="mt-1 text-rw-muted" data-testid="destination-kind">Destination: {destinationLabel(rider.destination?.kind)}</p>
      )}
      {!rider.account_active && <p className="mt-1"><StatusDot tone="red">Account deactivated. Remove this rider from the round.</StatusDot></p>}
      {issues.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-rw-muted" aria-label={`Open items for ${name}`}>
          {issues.map((i) => <li key={i.code}>{i.reason}</li>)}
        </ul>
      )}
      {rider.participating ? (
        <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className={label}>Vehicle
            <select className={field} value={vehicle} onChange={(e) => setVehicle(e.target.value as Vehicle)} aria-label={`Vehicle for ${name}`}>
              {(Object.keys(VEHICLE_LABEL) as Vehicle[]).map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}
            </select>
          </label>
          <label className={label}>Capacity (orders)
            <input className={field} type="number" min={1} max={1000} step={1} inputMode="numeric" value={capacity}
              onChange={(e) => setCapacity(e.target.value)} aria-label={`Capacity for ${name}`} required />
          </label>
          <label className={label}>Start
            <select className={field} value={start} onChange={(e) => setStart(e.target.value as DepotKind)} aria-label={`Start for ${name}`}>
              {DEPOT_KINDS.map((k) => <option key={k} value={k}>{START_LABEL[k]}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-3">
            <button disabled={busy} className={`${blackPill} disabled:opacity-40`} aria-label={`Save setup for ${name}`}>Save</button>
            <button type="button" disabled={busy} className={outlinePill} onClick={() => put({ participating: false }, "Removed from this round.")}
              aria-label={`Remove ${name} from this round`}>Remove</button>
          </div>
        </form>
      ) : (
        <button type="button" disabled={busy || !rider.account_active} className={`${outlinePill} mt-2`}
          onClick={() => put({ participating: true }, "Added back.")}>Add {name} back</button>
      )}
      {note && <div className="mt-2"><Message note={note} onReload={conflict ? () => { setNote(null); onReload(); } : undefined} /></div>}
    </li>
  );
}

function AddRider({ roundId, place, addable, onAdded, onUnauthorized }: {
  roundId: string; place: GoodsPlace | null; addable: RiderProfile[]; onAdded: () => void; onUnauthorized: () => void;
}) {
  const [riderId, setRiderId] = useState("");
  const [vehicle, setVehicle] = useState<Vehicle | "">("");
  const [capacity, setCapacity] = useState("10");
  const [start, setStart] = useState<DepotKind>(place === "B" ? "warehouse" : "office");
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const chosen = addable.find((p) => p.id === riderId);

  async function add(e: FormEvent) {
    e.preventDefault();
    const cap = Number(capacity);
    const v = vehicle || chosen?.default_vehicle;
    if (!chosen) return setNote({ kind: "error", text: "Choose a rider to add." });
    if (!v) return setNote({ kind: "error", text: "Choose a vehicle; this rider has no default." });
    if (!Number.isInteger(cap) || cap < 1 || cap > 1000) return setNote({ kind: "error", text: "Capacity is a whole number of orders from 1 to 1000." });
    setBusy(true); setNote(null);
    try {
      await api(`/api/admin/rounds/${roundId}/riders/${chosen.id}`, { method: "PUT", json: { vehicle: v, capacity: cap, start } });
      setNote({ kind: "ok", text: `${chosen.display_name} added.` });
      setRiderId(""); setVehicle("");
      onAdded();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      setNote({ kind: "error", text: err instanceof ApiError ? err.message : "Could not add the rider." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Add a rider to this round" testId="add-rider">
      {addable.length === 0 ? <p className="text-rw-muted">{place ? `No other active rider delivers from Place ${place}.` : "Every active rider is in this round."}</p> : (
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Rider
            <select className={field} value={riderId} onChange={(e) => setRiderId(e.target.value)} required>
              <option value="">Choose…</option>
              {addable.map((p) => <option key={p.id} value={p.id} disabled={!p.online}>{p.display_name} ({p.username}){!p.online && " · Offline"}</option>)}
            </select>
          </label>
          <label className={label}>Vehicle
            <select className={field} value={vehicle || chosen?.default_vehicle || ""} onChange={(e) => setVehicle(e.target.value as Vehicle)}>
              {!chosen?.default_vehicle && <option value="">Choose…</option>}
              {(Object.keys(VEHICLE_LABEL) as Vehicle[]).map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}
            </select>
          </label>
          <label className={label}>Capacity (orders)
            <input className={field} type="number" min={1} max={1000} step={1} inputMode="numeric" value={capacity}
              onChange={(e) => setCapacity(e.target.value)} required />
          </label>
          <label className={label}>Start
            <select className={field} value={start} onChange={(e) => setStart(e.target.value as DepotKind)}>
              {DEPOT_KINDS.map((k) => <option key={k} value={k}>{START_LABEL[k]}</option>)}
            </select>
          </label>
          <button disabled={busy} className={`${blackPill} disabled:opacity-40 sm:col-span-2 sm:justify-self-start`}>Add rider</button>
        </form>
      )}
      <div className="mt-3"><Message note={note} /></div>
    </Section>
  );
}
