// Primitives of the approved UI: logo, dot+label status, cards with a coloured top rule, progress track, dialog, page header.
// Presentational only: no data, no API, no router. Copied from the approved prototype (PR #28), which is not merged.
import "./ui.css";
import { useEffect, useId, useRef, type ReactNode } from "react";

export type Tone = "green" | "amber" | "blue" | "red";

export function Logo({ className = "" }: { className?: string }) {
  return <span className={`font-extrabold tracking-[-0.03em] ${className}`}>Route<span className="text-rw-tealdark">Wise</span></span>;
}

const DOT: Record<Tone, string> = { green: "bg-rw-green", amber: "bg-rw-amber", blue: "bg-rw-blue", red: "bg-rw-red" };
/** Status is always an 8 px dot, an 8 px gap and a bold ink label. Never a pill, never colour alone. */
export function StatusDot({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-2 font-bold text-rw-ink ${className}`}><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[tone]}`} />{children}</span>;
}

const RULE = { teal: "bg-rw-teal", blue: "bg-rw-blue", yellow: "bg-rw-yellow" } as const;
/** A main card: card surface, line border, 18 px radius, optional full-width coloured top rule. */
export function Card({ children, rule, className = "", label }: { children: ReactNode; rule?: keyof typeof RULE; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={`relative rounded-[18px] border-2 border-rw-line bg-rw-card ${className}`}>
      {rule && <span aria-hidden="true" className={`absolute -top-0.5 inset-x-0 h-1.5 ${RULE[rule]}`} />}
      {children}
    </section>
  );
}
export const cardTitle = "text-xl font-extrabold tracking-[-0.03em]";

export function Track({ value, max, label, fill = "bg-rw-teal", className = "h-2.5" }: { value: number; max: number; label: string; fill?: string; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-valuetext={`${value} of ${max}`}
      className={`w-full overflow-hidden rounded-full bg-rw-divider ${className}`}><div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} /></div>
  );
}

export const primaryButton = "inline-flex min-h-11 items-center justify-center rounded-full border-2 border-rw-ink bg-rw-ink px-7 text-base font-extrabold text-rw-paper shadow-[4px_4px_0_#17bc92] md:h-[45px]";
export const blackPill = "inline-flex min-h-11 items-center justify-center rounded-full border-2 border-rw-ink bg-rw-ink px-7 text-base font-extrabold text-rw-paper";
export const outlinePill = "inline-flex min-h-12 items-center justify-center rounded-full border-2 border-rw-ink bg-rw-paper px-5 text-base font-extrabold text-rw-ink disabled:opacity-40";
export const inputClass = "block min-h-12 w-full rounded-[13px] border-2 border-rw-line bg-rw-paper px-4 text-lg text-rw-ink";
export const quietButton = "inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-rw-muted";

/** A native <dialog>: focus moves in and stays in, Esc closes without saving, and focus returns to what opened it. */
export function Sheet({ open, onClose, title, variant, wide = false, children }: { open: boolean; onClose: () => void; title: string; variant: "drawer" | "sheet"; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { if (typeof el.showModal === "function") el.showModal(); else el.setAttribute("open", ""); }
    if (!open && el.open) { if (typeof el.close === "function") el.close(); else el.removeAttribute("open"); }
  }, [open]);
  const shape = variant === "drawer"
    ? `fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-none border-l-[3px] border-rw-ink ${wide ? "md:w-[min(920px,94vw)]" : "md:w-[493px]"}`
    : "m-auto mt-[26dvh] w-[min(587px,calc(100vw-2rem))] rounded-[20px] border-[3px] border-rw-ink";
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={`rw ${shape} overflow-y-auto bg-rw-card p-0 text-rw-ink`}>
      {open && (
        <div className={variant === "drawer" ? "p-5 md:px-8 md:pt-[44px]" : "p-5 md:p-8"}>
          <div className="flex items-start gap-3">
            <h2 id={id} className={`mr-auto font-extrabold leading-tight tracking-[-0.03em] ${variant === "drawer" ? "text-[26px] md:text-[30px]" : "text-[22px] md:text-2xl"}`}>{title}</h2>
            <button type="button" onClick={onClose} className={`${quietButton} -mr-2`}>Close</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Eyebrow, page title and subtitle on the left; the one primary action (or search) on the right. They stack on a phone. */
export function PageHeader({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0">
        <p className="text-[13px] font-extrabold uppercase tracking-[0.16em] text-rw-tealdark">{eyebrow}</p>
        <h1 className="mt-1 text-[32px] font-extrabold leading-[1.05] tracking-[-0.03em] md:text-[39px]">{title}</h1>
        <p className="mt-1 text-base font-medium text-rw-muted md:text-[17px]">{subtitle}</p>
      </div>
      {action && <div className="md:mr-1 md:mt-5">{action}</div>}
    </header>
  );
}
