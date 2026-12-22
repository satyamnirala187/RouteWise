// PROTOTYPE ONLY (Step 2A). A clickable admin workspace at /prototype/*. It calls no API, stores nothing and replaces no production
// screen. All data is synthetic and lives in this component's state; reloading the page resets it.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Navigate, NavLink, Route, Routes, useNavigate, useParams } from "react-router";
import type { Ctx } from "./ctx";
import Live from "./Live";
import Orders from "./Orders";
import Overview from "./Overview";
import Plan from "./Plan";
import RiderSample from "./Rider";
import Riders from "./Riders";
import { generatePlan, issuePlan, nextAction, renameRound, roundStatus, scenario, SCENARIOS, TABS, type ProtoState, type ScenarioId, type TabId } from "./model";
import { Chip, Dialog, inputClass, primaryButton, secondaryButton, TabIcon } from "./parts";

const SCREENS: Record<TabId, (c: Ctx) => React.ReactElement> = {
  overview: (c) => <Overview {...c} />, orders: (c) => <Orders {...c} />, riders: (c) => <Riders {...c} />, plan: (c) => <Plan {...c} />, live: (c) => <Live {...c} />,
};

export default function PrototypeApp() {
  // State lives here so it survives moving between the workspace and the rider sample (until the page reloads).
  const [s, setS] = useState<ProtoState>(() => scenario("attention"));
  return (
    <Routes>
      <Route path="rider" element={<RiderFrame />} />
      <Route path=":tab" element={<Workspace s={s} setS={setS} />} />
      <Route path="*" element={<Navigate to="/prototype/overview" replace />} />
    </Routes>
  );
}

function ProtoStrip({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 border-b border-slate-200 bg-slate-100 px-4 py-1 text-xs text-slate-600" data-testid="proto-strip">
      <b className="rounded-full border border-slate-300 bg-white px-2 py-0.5 font-semibold uppercase tracking-wide text-slate-700">Prototype</b>
      <span className="mr-auto">Synthetic data</span>{children}
    </div>
  );
}

function RiderFrame() {
  const [banner, setBanner] = useState(false), [offline, setOffline] = useState(false);
  const toggle = (label: string, on: boolean, set: (v: boolean) => void, id?: string) => (
    <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5" checked={on} onChange={(e) => set(e.target.checked)} data-testid={id} />{label}</label>
  );
  return (
    <div className="proto-rider min-h-dvh">
      <ProtoStrip>
        <NavLink to="/prototype/overview" className="inline-flex min-h-11 items-center underline">← Back to workspace</NavLink>
        {toggle("Update banner", banner, setBanner, "show-banner")}{toggle("Offline", offline, setOffline)}
      </ProtoStrip>
      <main><RiderSample banner={banner} offline={offline} /></main>
    </div>
  );
}

function Workspace({ s, setS }: { s: ProtoState; setS: (f: ProtoState | ((x: ProtoState) => ProtoState)) => void }) {
  const [announce, setAnnounce] = useState("");
  const [renaming, setRenaming] = useState(false);
  const navigate = useNavigate();
  useEffect(() => { if (!announce) return; const t = setTimeout(() => setAnnounce(""), 6000); return () => clearTimeout(t); }, [announce]);
  const go = useCallback((t: TabId) => navigate(`/prototype/${t}`), [navigate]);
  const say = useCallback((m: string) => setAnnounce(m), []);
  const update = useCallback((f: (x: ProtoState) => ProtoState, msg?: string) => { setS(f); if (msg) setAnnounce(msg); }, [setS]);
  const ctx: Ctx = { s, update, say, go };
  const next = nextAction(s);
  const st = roundStatus(s);
  const here = useParams().tab;
  const showPrimary = !(next.kind === "go" && next.tab === here);   // never offer "open this screen" on that screen
  const primary = () => {
    if (next.kind === "generate" || next.kind === "reoptimize") {
      update((x) => generatePlan(next.kind === "reoptimize" ? { ...x, plan: { ...x.plan, state: "none" } } : x), "Plan generated.");
      go("plan");
    } else if (next.kind === "issue") update(issuePlan, "Plan issued."), go("live");
    else go(next.tab);
  };
  const pick = (id: ScenarioId) => { setS(scenario(id)); setAnnounce(`Scenario: ${SCENARIOS.find((x) => x.id === id)?.label}.`); };
  return (
    <div className="proto-admin min-h-dvh">
      <ProtoStrip>
        <label className="flex items-center gap-1">Scenario
          <select aria-label="Prototype scenario" className="min-h-11 max-w-[10.5rem] rounded-lg border border-slate-300 bg-white px-2 text-slate-900 md:min-h-8 md:max-w-none" value={s.scenario} onChange={(e) => pick(e.target.value as ScenarioId)}>
            {SCENARIOS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select></label>
        <NavLink to="/prototype/rider" className="inline-flex min-h-11 items-center underline md:min-h-8">Rider screen sample</NavLink>
      </ProtoStrip>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
          <span className="hidden text-base font-semibold tracking-tight text-slate-900 md:block">RouteWise</span>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h1 className="sr-only">RouteWise admin workspace</h1>
            <p className="min-w-0 truncate text-sm font-semibold md:max-w-xl" title={s.roundName} data-testid="round-name">{s.roundName}</p>
            <button type="button" onClick={() => setRenaming(true)} className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-sm font-semibold text-brand-600 hover:bg-slate-100 md:min-h-9" aria-label="Rename round">Rename</button>
            <span className="shrink-0" data-testid="round-status"><Chip tone={st.tone}>{st.label}</Chip></span>
          </div>
          {showPrimary && <button type="button" onClick={primary} className={`${primaryButton} w-full md:w-auto`} data-testid="primary-action">{next.label}</button>}
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl">
        <nav aria-label="Workspace" className="sticky top-0 hidden h-dvh w-48 shrink-0 self-start border-r border-slate-200 bg-white p-3 md:block">
          <ul className="space-y-1">{TABS.map((t) => (
            <li key={t.id}><NavLink to={`/prototype/${t.id}`} className={({ isActive }) => `flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-semibold ${isActive ? "bg-brand-600/10 text-brand-600" : "text-slate-600 hover:bg-slate-100"}`}><TabIcon id={t.id} />{t.label}</NavLink></li>))}</ul>
        </nav>
        <main className="min-w-0 flex-1 px-4 pb-28 pt-6 md:px-10 md:pb-12 md:pt-10" id="main">
          <div className="mx-auto max-w-3xl"><TabScreen ctx={ctx} /></div>
        </main>
      </div>

      <nav aria-label="Workspace" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white md:hidden">
        <ul className="grid grid-cols-5">{TABS.map((t) => (
          <li key={t.id}><NavLink to={`/prototype/${t.id}`} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${isActive ? "text-brand-600" : "text-slate-600"}`}><TabIcon id={t.id} />{t.label}</NavLink></li>))}</ul>
      </nav>

      <p role="status" aria-live="polite" className="sr-only" data-testid="announce">{announce}</p>
      {announce && <p data-testid="toast" className="pointer-events-none fixed inset-x-0 bottom-20 z-30 mx-auto w-fit max-w-[calc(100vw-2rem)] rounded-lg bg-slate-900 px-3 py-2 text-sm text-white shadow-lg md:bottom-4 md:max-w-md" aria-hidden="true">{announce}</p>}
      <RenameDialog open={renaming} name={s.roundName} onClose={() => setRenaming(false)} onSave={(n) => { update((x) => renameRound(x, n), "Round renamed."); setRenaming(false); }} />
    </div>
  );
}

function TabScreen({ ctx }: { ctx: Ctx }) {
  const { tab } = useParams();
  const screen = SCREENS[tab as TabId];
  return screen ? screen(ctx) : <Navigate to="/prototype/overview" replace />;
}

function RenameDialog({ open, name, onClose, onSave }: { open: boolean; name: string; onClose: () => void; onSave: (n: string) => void }) {
  return <Dialog open={open} onClose={onClose} title="Rename round">{open && <RenameForm name={name} onClose={onClose} onSave={onSave} />}</Dialog>;
}
function RenameForm({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (n: string) => void }) {
  const [v, setV] = useState(name), [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!v.trim()) return setErr("A round needs a name."); onSave(v); };
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label className="block text-xs font-medium text-slate-600">Round name<input className={inputClass} value={v} maxLength={80} onChange={(e) => setV(e.target.value)} autoFocus /></label>
      {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondaryButton}>Cancel</button><button className={primaryButton}>Save name</button></div>
    </form>
  );
}
