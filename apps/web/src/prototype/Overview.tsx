// PROTOTYPE ONLY. Overview answers one question: can this round move forward? One sentence, the readiness list, and nothing else.
// The one next action lives in the top bar.
import type { Ctx } from "./ctx";
import { planBlockers, readiness, type Check } from "./model";
import { Chip } from "./parts";

const LABEL: Record<Check["status"], string> = { done: "Done", blocked: "Blocked", warning: "Review", pending: "Not yet" };
const TONE = { done: "ok", blocked: "bad", warning: "warn", pending: "neutral" } as const;

export default function Overview({ s, go }: Ctx) {
  const checks = readiness(s);
  const blockers = planBlockers(s) + (s.plan.state === "out_of_date" ? 1 : 0);
  const sentence = blockers ? `${blockers} thing${blockers > 1 ? "s" : ""} to fix before this round can move forward.`
    : s.plan.state === "issued" ? "The plan is issued and riders are working."
    : s.plan.state === "ready" ? "A plan is ready for your review."
    : "Everything is ready. Generate the plan.";
  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Overview</h1>
      <p role="status" className="text-2xl font-semibold leading-snug">{sentence}</p>
      <ol aria-label="Readiness" className="divide-y divide-slate-200 border-y border-slate-200">
        {checks.map((c) => {
          const body = (
            <>
              <span className="w-20 shrink-0"><Chip tone={TONE[c.status]}>{LABEL[c.status]}</Chip></span>
              <span className="min-w-0 flex-1"><span className="block text-base font-medium">{c.label}</span><span className="block text-slate-600">{c.detail}</span></span>
              {c.status !== "done" && <span aria-hidden="true" className="text-xl text-slate-400">›</span>}
            </>
          );
          return (
            <li key={c.id}>
              {c.status === "done"
                ? <div className="flex min-h-14 items-center gap-3 py-3">{body}</div>
                : <button type="button" onClick={() => go(c.tab)} className="flex min-h-14 w-full items-center gap-3 py-3 text-left hover:bg-slate-100/60">{body}</button>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
