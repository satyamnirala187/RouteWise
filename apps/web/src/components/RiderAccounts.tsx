import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, GOODS_PLACES, SESSION_CHECK_TIMEOUT_MS, VEHICLE_LABEL, type GoodsPlace, type RiderProfile, type Vehicle } from "../api";
import { blackPill, Card, cardTitle, inputClass, outlinePill, quietButton, StatusDot } from "../ui/primitives";
import { Message, type Note } from "./ui";

const field = `${inputClass} mt-1 font-normal`;
const submit = `${blackPill} w-full disabled:opacity-40 sm:w-auto`;

/** Rider accounts (M7): add, edit, set password, deactivate, reactivate. A typed password lives only in its form field until it is sent. */
export default function RiderAccounts({ riders, onSaved, onReload, onUnauthorized }: {
  riders: RiderProfile[]; onSaved: (r: RiderProfile) => void; onReload: () => void; onUnauthorized: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  return (
    <Card rule="teal" className="p-5 pt-6" label="Riders">
      <div className="flex items-center justify-between gap-3">
        <h2 className={cardTitle}>Riders</h2>
        {!adding && <button type="button" className={outlinePill} onClick={() => { setAdding(true); setNote(null); }}>Add rider</button>}
      </div>
      {adding && <AddRider onCancel={() => setAdding(false)} onUnauthorized={onUnauthorized}
        onAdded={(name) => { setAdding(false); setNote({ kind: "ok", text: `${name} added.` }); onReload(); }} />}
      <div className="mt-3 empty:hidden"><Message note={note} /></div>
      {riders.length === 0 && !adding && <p className="mt-3 text-rw-muted">No riders yet.</p>}
      <ul className="mt-2 divide-y divide-rw-divider">
        {riders.map((r) => (
          <li key={r.id} className="py-2" data-testid="rider-profile">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-full max-sm:hidden border border-rw-line bg-rw-deep text-sm font-extrabold">{r.display_name[0]}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[17px] font-extrabold leading-tight">{r.display_name}</span>
                <span className="block break-words text-sm text-rw-muted">{r.username}<span className="max-sm:hidden"> · {r.default_vehicle ? VEHICLE_LABEL[r.default_vehicle] : "No vehicle"}</span> · {r.place ? `Place ${r.place}` : "No place"}</span>
              </span>
              <StatusDot tone={r.account_active ? "green" : "amber"}>{r.account_active ? "Active" : "Deactivated"}</StatusDot>
              <button type="button" className={`${quietButton} underline`} aria-expanded={openId === r.id} aria-label={`Edit ${r.display_name}`}
                onClick={() => setOpenId(openId === r.id ? null : r.id)}>Edit</button>
            </div>
            {openId === r.id && <EditRider rider={r} onSaved={onSaved} onReload={onReload} onUnauthorized={onUnauthorized} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** One request with its result on screen. `conflict`: someone else changed the rider meanwhile. */
export function useSend(onUnauthorized: () => void) {
  const [note, setNote] = useState<Note>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  async function send<T>(path: string, method: string, json: object | undefined, done: (answer: T) => Note) {
    setBusy(true); setNote(null); setConflict(false);
    try {
      setNote(done(await api<T>(path, { method, json, signal: AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS) })));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      setConflict(err instanceof ApiError && err.status === 409);
      setNote({ kind: "error", text: err instanceof ApiError ? err.message : "The server did not answer." });
    } finally {
      setBusy(false);
    }
  }
  return { note, setNote, conflict, busy, send };
}

export function PasswordField({ label }: { label: string }) {
  const [shown, setShown] = useState(false);   // the admin has to pass it on to the rider, so it can be read back before it is sent
  return (
    <div>
      <label className="block text-base font-bold">{label}
        <input name="password" type={shown ? "text" : "password"} autoComplete="new-password" autoCapitalize="none" spellCheck={false} required minLength={12} maxLength={256}
          placeholder="12 characters or more" className={field} />
      </label>
      <label className="flex min-h-11 w-fit items-center gap-2 text-[15px] font-bold text-rw-muted">
        <input type="checkbox" className="size-5 accent-rw-ink" checked={shown} onChange={(e) => setShown(e.target.checked)} />Show password
      </label>
    </div>
  );
}

function VehicleOptions() {
  return <>{(Object.keys(VEHICLE_LABEL) as Vehicle[]).map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}</>;
}

function PlaceOptions() {
  return <>{GOODS_PLACES.map((p) => <option key={p} value={p}>Place {p}</option>)}</>;
}

/** Asked once more before an account is closed. */
export function Deactivate({ name, text, busy, onYes, onAsk }: { name: string; text: string; busy: boolean; onYes: () => void; onAsk: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={outlinePill} onClick={() => { setAsking(true); onAsk(); }}>Deactivate</button>;
  return (
    <div role="group" aria-label={`Deactivate ${name}?`} className="rounded-[13px] border-2 border-rw-ink p-4">
      <p className="text-[17px] font-extrabold">Deactivate {name}?</p>
      <p className="mt-1 text-rw-muted">{text}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" autoFocus className={outlinePill} onClick={() => setAsking(false)}>Cancel</button>
        <button type="button" disabled={busy} className={`${blackPill} disabled:opacity-40`} onClick={onYes}>Yes, deactivate</button>
      </div>
    </div>
  );
}

function AddRider({ onAdded, onCancel, onUnauthorized }: { onAdded: (name: string) => void; onCancel: () => void; onUnauthorized: () => void }) {
  const { note, busy, send } = useSend(onUnauthorized);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    send<RiderProfile>("/api/admin/riders", "POST", Object.fromEntries(new FormData(e.currentTarget)), (r) => { onAdded(r.display_name); return null; });
  }
  return (
    <form onSubmit={save} className="mt-3 border-b-2 border-rw-divider pb-5" aria-label="Add rider">
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <label className="block text-base font-bold">Name<input name="display_name" autoFocus autoComplete="off" required maxLength={100} className={field} /></label>
        <label className="block text-base font-bold">Default vehicle
          <select name="default_vehicle" required defaultValue="" className={field}><option value="" disabled>Choose</option><VehicleOptions /></select>
        </label>
        <label className="block text-base font-bold">Username
          <input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required pattern="[A-Za-z0-9._\-]{3,64}" title="3 to 64 letters, numbers, dots, dashes or underscores" className={field} />
        </label>
        <PasswordField label="Password" />
        <label className="block text-base font-bold">Delivers only from
          <select name="place" required defaultValue="" className={field}><option value="" disabled>Choose</option><PlaceOptions /></select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button disabled={busy} className={submit}>Add rider</button>
        <button type="button" className={quietButton} onClick={onCancel}>Cancel</button>
      </div>
      <div className="mt-3 empty:hidden"><Message note={note} /></div>
    </form>
  );
}

function EditRider({ rider, onSaved, onReload, onUnauthorized }: {
  rider: RiderProfile; onSaved: (r: RiderProfile) => void; onReload: () => void; onUnauthorized: () => void;
}) {
  const [name, setName] = useState(rider.display_name);
  const [vehicle, setVehicle] = useState<Vehicle | "">(rider.default_vehicle ?? "");
  const [place, setPlace] = useState<GoodsPlace | "">(rider.place ?? "");
  const { note, setNote, conflict, busy, send } = useSend(onUnauthorized);
  useEffect(() => { setName(rider.display_name); setVehicle(rider.default_vehicle ?? ""); setPlace(rider.place ?? ""); }, [rider.version]);
  const url = `/api/admin/riders/${rider.id}`;

  function saveProfile(e: FormEvent) {
    e.preventDefault();
    send<RiderProfile>(url, "PATCH", { version: rider.version, display_name: name.trim(), ...(vehicle && { default_vehicle: vehicle }), ...(place && { place }) },
      (r) => { onSaved(r); return { kind: "ok", text: "Saved." }; });
  }
  function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    send(`${url}/password`, "PUT", Object.fromEntries(new FormData(form)), () => { form.reset(); return { kind: "ok", text: `Password set. ${rider.display_name} is signed out.` }; });
  }
  const deactivate = () => send<RiderProfile & { rounds_invalidated: number }>(`${url}/deactivate`, "POST", undefined, ({ rounds_invalidated: n, ...r }) => {
    onSaved(r);
    return n > 0 ? { kind: "warn", text: `Deactivated. ${n} ${n === 1 ? "round needs" : "rounds need"} a new plan.` } : { kind: "ok", text: "Deactivated." };
  });

  const reactivate = () => send<RiderProfile>(`${url}/reactivate`, "POST", undefined, (r) => { onSaved(r); return { kind: "ok", text: "Reactivated." }; });

  return (
    <div className="space-y-4 pb-3 pt-3">
      <form onSubmit={saveProfile} className="grid gap-x-4 gap-y-3 sm:grid-cols-2 sm:items-end">
        <label className="block text-base font-bold">Name<input className={field} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} /></label>
        <label className="block text-base font-bold">Default vehicle
          <select className={field} value={vehicle} onChange={(e) => setVehicle(e.target.value as Vehicle)}>
            {!rider.default_vehicle && <option value="">Not set</option>}<VehicleOptions />
          </select>
        </label>
        <label className="block text-base font-bold">Delivers only from
          <select className={field} value={place} onChange={(e) => setPlace(e.target.value as GoodsPlace)}>
            {!rider.place && <option value="">Not set</option>}<PlaceOptions />
          </select>
        </label>
        <button disabled={busy} className={submit}>Save</button>
      </form>
      {!rider.account_active ? <button type="button" disabled={busy} className={outlinePill} onClick={reactivate}>Reactivate</button> : (
        <>
          <form onSubmit={savePassword} className="grid gap-x-4 sm:grid-cols-[1fr_auto]" aria-label="Set password">
            <PasswordField label="New password" />
            <button disabled={busy} className={`${submit} sm:mt-7 sm:h-12`}>Set password</button>
          </form>
          <Deactivate name={rider.display_name} text="They are signed out now, and their rounds need a new plan." busy={busy} onYes={deactivate} onAsk={() => setNote(null)} />
        </>
      )}
      <Message note={note} onReload={conflict ? () => { setNote(null); onReload(); } : undefined} />
    </div>
  );
}
