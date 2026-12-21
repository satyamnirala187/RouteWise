// PROTOTYPE ONLY. Overview: where am I, what is wrong, what do I do next.
import { card, secondaryButton } from "../components/ui";
import type { Ctx } from "./ctx";
import { nextAction, planBlockers, readiness, rejectedRows, roundStatus, unconfirmedSnaps, warningCount, type Check } from "./model";
import { Chip } from "./parts";

const CHECK_LABEL: Record<Check["status"], string> = { done: "Done", blocked: "Blocked", warning: "Needs review", pending: "Not yet" };
const CHECK_TONE = { done: "ok", blocked: "bad", warning: "warn", pending: "neutral" } as const;

export default function Overview({ s, go }: Ctx) {
  const checks = readiness(s);
  const next = nextAction(s);
  const st = roundStatus(s);
  const blockers = planBlockers(s) + (s.plan.state === "out_of_date" ? 1 : 0);
  const warnings = warningCount(s) + unconfirmedSnaps(s);
  const ready = s.riders.filter((r) => r.inRound && r.account === "active" && r.confirmation === "confirmed").length;
  const inRound = s.riders.filter((r) => r.inRound).length;
  const headline = blockers ? `${blockers} thing${blockers > 1 ? "s" : ""} need${blockers > 1 ? "" : "s"} fixing before this round can run.`
    : s.plan.state === "issued" ? "The plan is issued and riders are working." : s.plan.state === "ready" ? "A plan is ready for your review." : "Everything is ready. Generate the plan.";
  const tiles: { label: string; value: string; sub?: string; tone?: "bad" | "warn" }[] = [
    { label: "Orders", value: String(s.orders.length), sub: rejectedRows(s) ? `${rejectedRows(s)} of ${s.totalRows} rows not imported` : `${s.totalRows} rows imported` },
    { label: "Riders ready", value: `${ready}/${inRound}`, sub: "active and confirmed" },
    { label: "Blockers", value: String(blockers), tone: blockers ? "bad" : undefined },
    { label: "Warnings", value: String(warnings), tone: warnings ? "warn" : undefined },
  ];
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Overview</h1>
      <section aria-label="Where things stand" className={`${card} flex flex-wrap items-center gap-3`}>
        <div className="mr-auto min-w-0">
          <p className="flex items-center gap-2 text-sm text-slate-600">Round status <Chip tone={st.tone}>{st.label}</Chip></p>
          <p role="status" className="mt-1 text-base font-semibold">{headline}</p>
          <p className="mt-0.5 text-sm text-slate-700"><span className="font-medium">Next:</span> {next.why}</p>
        </div>
        <button type="button" onClick={() => go(next.tab)} className={secondaryButton}>{next.label} →</button>
      </section>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Counts">
        {tiles.map((t) => (
          <li key={t.label} className={`${card} ${t.tone === "bad" ? "ring-red-300" : t.tone === "warn" ? "ring-amber-300" : ""}`}>
            <p className="text-sm text-slate-600">{t.label}</p>
            <p className={`text-2xl font-semibold ${t.tone === "bad" ? "text-red-800" : ""}`}>{t.value}</p>
            {t.sub && <p className="text-xs text-slate-600">{t.sub}</p>}
          </li>
        ))}
      </ul>
      <section className={card} aria-labelledby="ready-title">
        <h2 id="ready-title" className="mb-2 text-lg font-semibold">Readiness</h2>
        <ol className="divide-y divide-slate-100">
          {checks.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <span className="w-32 shrink-0"><Chip tone={CHECK_TONE[c.status]}>{CHECK_LABEL[c.status]}</Chip></span>
              <span className="min-w-0 flex-1"><span className="block font-medium">{c.label}</span><span className="block text-sm text-slate-700">{c.detail}</span></span>
              {c.status !== "done" && <button type="button" onClick={() => go(c.tab)} className="min-h-11 rounded-md px-3 text-sm font-semibold text-brand-700 underline">Open {c.tab}</button>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
