import { useEffect, useState } from "react";
import { api, ApiError, type ImportPreview } from "../api";
import { blackPill, Sheet, StatusDot } from "../ui/primitives";

const discard = (id: string) => { api(`/api/admin/imports/${id}`, { method: "DELETE" }).catch(() => undefined); };  // an unsaved preview also expires on the server

/** The chosen workbook, checked by the server. Nothing is saved until Import. By default every row must be valid; when some are
 * not, the button says how many it skips, and pressing it is the admin's choice to import the rest. */
export default function ImportSheet({ file, onClose, onImported, onUnauthorized }: {
  file: File | null; onClose: () => void; onImported: (roundId: string) => void; onUnauthorized: () => void;
}) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function fail(e: unknown) {
    if (e instanceof ApiError && e.status === 401) return onUnauthorized();
    setError(e instanceof ApiError ? e.message : "The server could not be reached.");
  }

  useEffect(() => {
    if (!file) return;
    let shown = true;
    setPreview(null); setError(null);
    const form = new FormData();
    form.append("file", file);
    api<ImportPreview>("/api/admin/imports", { method: "POST", form })
      .then((p) => { if (shown) setPreview(p); else discard(p.id); })
      .catch((e) => { if (shown) fail(e); });
    return () => { shown = false; };
  }, [file]);

  const s = preview?.summary;
  const place = preview?.rows.find((r) => r.values.place)?.values.place;   // one for the whole file, or the server refused it
  const bad = s?.rows_with_errors ?? 0;
  const valid = s && s.file_errors.length === 0 ? s.total_rows - bad : 0;

  async function commit() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ round_id: string }>(`/api/admin/imports/${preview.id}/commit`, { method: "POST", json: { partial: bad > 0 } });
      setPreview(null);   // saved: closing must not discard it
      onImported(r.round_id);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  const close = () => { if (preview && !busy) { discard(preview.id); setPreview(null); } onClose(); };

  const hasError = (r: ImportPreview["rows"][number]) => r.issues.some((i) => i.severity === "error");
  const rank = (r: ImportPreview["rows"][number]) => (hasError(r) ? 0 : r.issues.length > 0 ? 1 : 2);   // rows with a problem first, else file order
  const rows = preview ? [...preview.rows].sort((a, b) => rank(a) - rank(b)) : [];
  return (
    <Sheet open={!!file} onClose={close} title={file?.name ?? ""} variant="sheet">
      <div data-testid="import-sheet">
        <p role="status" className="mt-1 text-lg text-rw-muted">
          {s ? [`${s.total_rows} ${s.total_rows === 1 ? "row" : "rows"} found`, bad > 0 && `${bad} with errors`, s.needs_pin > 0 && `${s.needs_pin} to fix pin`, s.file_errors.length === 0 && place && `Place ${place}`].filter(Boolean).join(" · ") : error ? "" : "Checking…"}
        </p>
        {s?.file_errors.map((m) => <p key={m} role="alert" className="mt-3"><StatusDot tone="red">{m}</StatusDot></p>)}
        {s?.file_warnings.map((m) => <p key={m} className="mt-2"><StatusDot tone="amber">{m}</StatusDot></p>)}
        {rows.length > 0 && (
          <div className="mt-4 max-h-[36dvh] overflow-y-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Rows in {file?.name}</caption>
              <thead className="sr-only"><tr><th>Customer</th><th>Product</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.row} data-testid="import-row" className={`border-b border-rw-divider align-top ${hasError(r) ? "bg-rw-highlight" : ""}`}>
                    <td className={`w-[55%] break-words py-1 pr-3 text-base font-extrabold ${hasError(r) ? "pl-2" : ""}`}>
                      {r.values.name ?? `Row ${r.row}`}
                      {r.issues.map((i) => (
                        <span key={i.message} className="block text-sm font-bold text-rw-muted">
                          <StatusDot tone={i.severity === "error" ? "red" : "amber"}><span>Row {r.row}: {i.message}</span></StatusDot>
                        </span>
                      ))}
                    </td>
                    <td className="break-words py-1 text-base text-rw-muted">{r.values.product}{r.values.product && r.values.quantity && ` × ${r.values.quantity}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <p role="alert" className="mt-4"><StatusDot tone="red">{error}</StatusDot></p>}
        {valid > 0 && (
          <div className="mt-5 flex justify-end">
            <button type="button" disabled={busy} onClick={commit} className={`${blackPill} disabled:opacity-40`}>
              {bad > 0 ? `Import ${valid}, skip ${bad}` : `Import ${valid}`}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
