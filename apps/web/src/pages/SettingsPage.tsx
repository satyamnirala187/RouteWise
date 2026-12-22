import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, DEPOT_KINDS, type Depot, type DepotKind, type Depots, type RiderProfile } from "../api";
import { mapsUrl } from "../components/Badges";
import RiderAccounts, { Result } from "../components/RiderAccounts";
import { COORD_HELP, parseCoords, type Note } from "../components/ui";
import { blackPill, Card, cardTitle, inputClass, PageHeader, StatusDot } from "../ui/primitives";
import { useErrorHandler } from "../useRounds";

const DEPOT_NAME: Record<DepotKind, string> = { office: "Office", warehouse: "Warehouse" };

// Rider accounts (M7) and Office/Warehouse (2C).
export default function SettingsPage({ onUnauthorized, embedded = false }: { onUnauthorized: () => void; embedded?: boolean }) {
  const [depots, setDepots] = useState<Depots | null>(null);
  const [riders, setRiders] = useState<RiderProfile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handle = useErrorHandler(onUnauthorized, setError, "Could not load settings.");

  const load = useCallback((signal?: AbortSignal) => {
    api<Depots>("/api/admin/depots", { signal }).then(setDepots).catch(handle);
    api<RiderProfile[]>("/api/admin/riders", { signal }).then(setRiders).catch(handle);
  }, [handle]);
  useEffect(() => { const ac = new AbortController(); load(ac.signal); return () => ac.abort(); }, [load]);

  return (
    <div className="space-y-4">
      {!embedded && <PageHeader eyebrow="Setup" title="Office & riders" subtitle={riders ? `${riders.filter((r) => r.account_active).length} active riders` : " "} />}
      {error && <p role="alert"><StatusDot tone="red">{error}</StatusDot></p>}
      {depots === null || riders === null ? (!error && <p role="status" className="text-rw-muted">Loading…</p>) : (
        <>
          <RiderAccounts riders={riders} onUnauthorized={onUnauthorized} onReload={() => load()}
            onSaved={(u) => setRiders((list) => list && list.map((x) => (x.id === u.id ? u : x)))} />
          <div className="grid gap-4 md:grid-cols-2">
            {DEPOT_KINDS.map((k) => (
              <DepotCard key={k} kind={k} depot={depots[k]} onUnauthorized={onUnauthorized}
                onSaved={(d) => setDepots((cur) => cur && { ...cur, [k]: d })} onReload={() => load()} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function DepotCard({ kind, depot, onSaved, onReload, onUnauthorized }: {
  kind: DepotKind; depot: Depot | null; onSaved: (d: Depot) => void; onReload: () => void; onUnauthorized: () => void;
}) {
  const [label, setLabel] = useState(depot?.label ?? DEPOT_NAME[kind]);
  const [coords, setCoords] = useState(depot ? `${depot.lat}, ${depot.lng}` : "");
  const [note, setNote] = useState<Note>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  // A newer server version (after a save or a reload) replaces the form fields.
  useEffect(() => {
    setLabel(depot?.label ?? DEPOT_NAME[kind]);
    setCoords(depot ? `${depot.lat}, ${depot.lng}` : "");
  }, [depot?.version]); // only a new server version resets the form
  const reload = () => { setNote(null); setConflict(false); onReload(); };

  async function save(e: FormEvent) {
    e.preventDefault();
    const c = parseCoords(coords);
    if (!c) return setNote({ kind: "error", text: `Enter the ${DEPOT_NAME[kind]} as latitude, longitude (for example 28.6951, 77.2147).` });
    setBusy(true); setNote(null); setConflict(false);
    try {
      const saved = await api<Depot>(`/api/admin/depots/${kind}`, {
        method: "PUT", json: { version: depot?.version ?? null, label: label.trim(), lat: c[0], lng: c[1] },
      });
      const n = saved.confirmations_invalidated ?? 0;
      onSaved(saved);
      setNote(n > 0
        ? { kind: "warn", text: `Saved. ${n} rider confirmation(s) used the old location and must be confirmed again.` }
        : { kind: "ok", text: "Saved." });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      setConflict(err instanceof ApiError && err.status === 409);
      setNote({ kind: "error", text: err instanceof ApiError ? err.message : "Save failed." });
    } finally {
      setBusy(false);
    }
  }

  const id = `depot-${kind}`;
  return (
    <Card label={DEPOT_NAME[kind]} className="p-5"><div data-testid={id}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={cardTitle}>{DEPOT_NAME[kind]}</h2>
        {!depot && <StatusDot tone="amber">Not set</StatusDot>}
      </div>
      <form onSubmit={save} className="mt-3 space-y-3">
        <label className="block text-base font-bold">Label
          <input className={`${inputClass} mt-1 font-normal`} value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={100} />
        </label>
        <label className="block text-base font-bold">Coordinates (latitude, longitude)
          <input className={`${inputClass} mt-1 font-normal`} value={coords} onChange={(e) => setCoords(e.target.value)} placeholder="28.6951, 77.2147"
            inputMode="decimal" aria-describedby={`${id}-help`} required />
        </label>
        <p id={`${id}-help`} className="text-sm text-rw-muted">{COORD_HELP} Moving it asks every rider who starts or ends here to confirm again.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={busy} className={`${blackPill} disabled:opacity-40`}>{depot ? `Save ${DEPOT_NAME[kind]}` : `Set ${DEPOT_NAME[kind]}`}</button>
          {depot && (
            <a className="inline-flex min-h-11 items-center text-base font-bold text-rw-tealdark underline" target="_blank" rel="noopener noreferrer" href={mapsUrl(depot.lat, depot.lng)}>
              Check in Google Maps ↗
            </a>
          )}
        </div>
      </form>
      <div className="mt-3"><Result note={note} onReload={conflict ? reload : undefined} /></div>
    </div></Card>
  );
}
