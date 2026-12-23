import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, DESTINATION_KINDS, KIND_LABEL, PRIVATE_KINDS, type ConfirmationState, type DestinationKind, type RiderSetup } from "../api";
import { blackPill, inputClass, outlinePill } from "../ui/primitives";
import { Message, parseCoords, type Note } from "./ui";

/** Where the rider's route ends in one round. One button saves the choice and confirms the rider's setup; after that only
 * "Change destination" is left. Coordinates stay in component state only. */
export default function DestinationCard({ roundId, state, onUnauthorized, onChanged, disabled = false }: {
  roundId: string;
  state: ConfirmationState | null;   // as the page last read it: when an admin's change asks for a new confirmation, the card follows
  onUnauthorized: () => void;
  onChanged?: () => void;            // after a save, confirm or reload, e.g. to refresh the delivery view
  disabled?: boolean;                // 4D: the rider's route is being recalculated; setup changes wait so the run cannot go stale
}) {
  const [setup, setSetup] = useState<RiderSetup | null>(null);
  const [kind, setKind] = useState<DestinationKind | "">("");
  const [coords, setCoords] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);

  const adopt = useCallback((s: RiderSetup) => {
    setSetup(s);
    setKind(s.destination?.kind ?? "");
    setCoords(s.destination && PRIVATE_KINDS.includes(s.destination.kind) && s.destination.lat != null
      ? `${s.destination.lat}, ${s.destination.lng}` : "");
  }, []);

  const load = useCallback((signal?: AbortSignal) =>
    api<RiderSetup>(`/api/rider/rounds/${roundId}`, { signal }).then((s) => { if (!signal?.aborted) adopt(s); }), [roundId, adopt]);

  useEffect(() => {
    const ac = new AbortController();
    load(ac.signal).catch((e) => {
      if (ac.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) onUnauthorized();
      else setNote({ kind: "error", text: "Could not load your destination." });
    });
    return () => ac.abort();
  }, [load, state, onUnauthorized]);

  if (!setup) return note ? <Message note={note} /> : <p role="status" className="text-rw-muted">Loading…</p>;

  const confirmed = setup.confirmation.state === "confirmed";
  const unsaved = kind !== (setup.destination?.kind ?? "") || (PRIVATE_KINDS.includes(kind as DestinationKind) &&
    coords.replace(/\s/g, "") !== (setup.destination?.lat != null ? `${setup.destination.lat},${setup.destination.lng}` : ""));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!kind || !setup) return;
    let body: Record<string, unknown> = { kind };
    if (PRIVATE_KINDS.includes(kind)) {
      const c = parseCoords(coords);
      if (!c) return setNote({ kind: "error", text: "Enter latitude, longitude" });
      body = { kind, lat: c[0], lng: c[1] };
    }
    setBusy(true); setNote(null);
    try {
      let s = setup;
      if (unsaved) { s = await api<RiderSetup>(`/api/rider/rounds/${roundId}/destination`, { method: "PUT", json: body }); adopt(s); }
      if (s.confirmation.state !== "confirmed") {
        s = await api<RiderSetup>(`/api/rider/rounds/${roundId}/confirm`, { method: "POST", json: { config_version: s.config_version } });
        adopt(s);
      }
      setChanging(false);
      onChanged?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      if (err instanceof ApiError && err.code === "configuration_changed") await load().catch(() => undefined);  // show the current version before asking again
      onChanged?.();
      setNote({ kind: "error", text: err instanceof ApiError ? err.message : "Not saved. Try again.", details: err instanceof ApiError ? err.details : [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="destination-card" data-round={roundId}>
      <span role="status" data-testid="confirmation" className="sr-only">{confirmed ? `Destination confirmed: ${KIND_LABEL[setup.destination!.kind]}` : "Destination not confirmed"}</span>
      {confirmed && !changing ? (
        <button type="button" className={`${outlinePill} w-full`} disabled={disabled} onClick={() => { setChanging(true); setNote(null); }}>Change destination</button>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <fieldset>
            <legend className="text-xl font-extrabold tracking-[-0.03em]">Where should your route end?</legend>
            <div className="mt-2 grid gap-2">
              {DESTINATION_KINDS.map((k) => (
                <label key={k} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-[13px] border-2 bg-rw-paper px-3 font-bold ${kind === k ? "border-rw-ink" : "border-rw-line"}`}>
                  <input type="radio" name={`destination-${roundId}`} value={k} checked={kind === k} onChange={() => setKind(k)} className="size-5 accent-rw-tealdark" />
                  {KIND_LABEL[k]}
                </label>
              ))}
            </div>
          </fieldset>
          {kind && PRIVATE_KINDS.includes(kind) && (
            <label className="block font-bold">{KIND_LABEL[kind]} location (latitude, longitude)
              <input className={`${inputClass} mt-1`} value={coords} onChange={(e) => setCoords(e.target.value)} inputMode="decimal" placeholder="28.7027, 77.1940" autoComplete="off" />
            </label>
          )}
          <button disabled={busy || disabled || !kind} className={`${blackPill} min-h-12 w-full disabled:opacity-40`}>Confirm destination</button>
        </form>
      )}
      <div className="mt-2 empty:hidden"><Message note={note} /></div>
    </div>
  );
}
