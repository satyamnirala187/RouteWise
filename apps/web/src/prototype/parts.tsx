// PROTOTYPE ONLY. Small shared pieces for the workspace screens.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { primaryButton, secondaryButton } from "../components/ui";
import type { RoundStatus, TabId } from "./model";

const TONE = {
  neutral: "bg-slate-100 text-slate-800", ok: "bg-emerald-100 text-emerald-900", warn: "bg-amber-100 text-amber-950", bad: "bg-red-100 text-red-800",
} as const;
export type Tone = keyof typeof TONE;
export function Chip({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{children}</span>;
}
export const statusTone = (s: RoundStatus) => s.tone;

/** One quiet line per page saying what is mocked. Always text, never colour alone. */
export function ProtoNote({ children }: { children: ReactNode }) {
  return <p className="text-sm text-slate-500"><b className="font-semibold">Prototype:</b> {children}</p>;
}

/** A collapsed section: one readable line that opens on demand (native <details>, keyboard and screen-reader friendly). */
export function More({ summary, children, open }: { summary: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-base font-medium text-slate-700 marker:hidden hover:text-slate-900">
        <span aria-hidden="true" className="text-slate-400 transition-transform group-open:rotate-90">›</span>{summary}
      </summary>
      <div className="pb-2 pt-1">{children}</div>
    </details>
  );
}

/** A "More" button that opens a short list of secondary actions. Escape and clicking elsewhere close it. */
export function MoreMenu({ label, items }: { label: string; items: { label: string; onSelect: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  return (
    <div ref={ref} className="relative"
      onKeyDown={(e) => { if (e.key === "Escape" && open) { setOpen(false); ref.current?.querySelector("button")?.focus(); } }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <button type="button" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-11 items-center rounded-md px-3 font-medium text-slate-700 hover:bg-slate-100">More</button>
      {open && (
        <ul className="absolute right-0 z-20 mt-1 w-52 rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
          {items.map((it) => (
            <li key={it.label}><button type="button" onClick={() => { setOpen(false); it.onSelect(); }}
              className={`flex min-h-11 w-full items-center px-4 text-left hover:bg-slate-50 ${it.danger ? "text-red-800" : "text-slate-800"}`}>{it.label}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const dangerButton = "min-h-11 rounded-md px-4 font-semibold text-red-800 ring-1 ring-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60";

/** A native <dialog>: focus is trapped, Escape and the backdrop close it, the page behind is inert. "drawer" is a side panel on
 * wide screens and a bottom sheet on phones. */
export function Dialog({ open, onClose, title, children, variant = "modal" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; variant?: "modal" | "drawer";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { if (typeof el.showModal === "function") el.showModal(); else el.setAttribute("open", ""); }
    if (!open && el.open) { if (typeof el.close === "function") el.close(); else el.removeAttribute("open"); }
  }, [open]);
  const shape = variant === "drawer"
    ? "m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-2xl md:ml-auto md:mt-0 md:h-dvh md:max-h-dvh md:w-[28rem] md:rounded-none"
    : "m-auto w-[min(92vw,28rem)] rounded-xl";
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={`${shape} overflow-y-auto bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40`}>
      {open && (
        <div className="space-y-4 p-4">
          <div className="flex items-start gap-2">
            <h2 id={titleId} className="mr-auto text-lg font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 inline-flex size-11 items-center justify-center rounded-md text-xl text-slate-600 hover:bg-slate-100">×</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({ open, title, confirmLabel, danger, onConfirm, onClose, children }: {
  open: boolean; title: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void; children: ReactNode;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="space-y-3 text-sm text-slate-700">{children}</div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={onConfirm} className={danger ? "min-h-11 rounded-md bg-red-700 px-4 font-semibold text-white hover:bg-red-800" : primaryButton}>{confirmLabel}</button>
      </div>
    </Dialog>
  );
}

const ICON: Record<TabId, string> = {
  overview: "M4 4h6v7H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 15h6v5H4z",
  orders: "M5 4h14v16H5zM8 9h8M8 13h8M8 17h5",
  riders: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c0-4 3.5-6 8-6s8 2 8 6",
  plan: "M5 19V5M5 19h14M8 15l4-5 3 3 4-6",
  live: "M3 12h4l3-7 4 14 3-7h4",
};
export function TabIcon({ id }: { id: TabId }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[id]} /></svg>;
}

export function Bar({ value, max, label, tone = "bg-brand-600" }: { value: number; max: number; label: string; tone?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-valuetext={`${value} of ${max}`}
      className="h-2 w-full overflow-hidden rounded-full bg-slate-200"><div className={`h-full ${tone}`} style={{ width: `${pct}%` }} /></div>
  );
}

export const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
