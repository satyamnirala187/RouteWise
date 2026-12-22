// PROTOTYPE ONLY. A clickable RouteWise UI at /prototype/*, built to the owner's UI handover (Prepare, Live, History, Rider, Login).
// It calls no API, stores nothing and replaces no production screen. All data is synthetic and lives in this component's state.
// "?clean=1" hides the prototype strip and "?state=<id>" opens a state directly (both used for screenshots against the references).
import { useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router";
import History from "./History";
import Live from "./Live";
import Login from "./Login";
import { scenario, SCENARIOS, type Ctx, type ScenarioId, type State } from "./model";
import { Logo } from "./parts";
import Prepare from "./Prepare";
import Rider from "./Rider";

const TABS = [{ id: "prepare", label: "Prepare" }, { id: "live", label: "Live" }, { id: "history", label: "History" }] as const;

export default function PrototypeApp() {
  const [params] = useSearchParams(), go = useNavigate(), here = useLocation().pathname;
  const first = SCENARIOS.find((x) => x.id === params.get("state"))?.id ?? "start";   // "?state=issued" opens a state directly
  const [s, setS] = useState<State>(() => scenario(first));
  const [offline, setOffline] = useState(false), [banner, setBanner] = useState(false), [queued, setQueued] = useState(0);
  const clean = params.has("clean");
  const ctx: Ctx = { s, update: (f) => setS(f) };
  const pick = (id: ScenarioId) => { setS(scenario(id)); setQueued(0); go(`/prototype/${SCENARIOS.find((x) => x.id === id)!.page}${clean ? "?clean=1" : ""}`); };
  const toggleOffline = (v: boolean) => { setOffline(v); if (!v) setQueued(0); };
  const rider = here.endsWith("/rider");

  return (
    <div className="rw flex min-h-dvh flex-col bg-rw-canvas text-rw-ink">
      {!clean && (
        <div className="flex flex-wrap items-center gap-x-4 border-b border-rw-line bg-rw-sidebar px-4 py-1 text-xs text-rw-muted" data-testid="proto-strip">
          <b className="rounded-full border border-rw-line bg-rw-card px-2 py-0.5 uppercase tracking-wide text-rw-ink">Prototype</b>
          <span className="mr-auto">Synthetic data</span>
          <label className="flex min-h-11 items-center gap-1">State
            <select aria-label="Prototype state" className="min-h-8 rounded-lg border border-rw-line bg-rw-paper px-2 text-rw-ink" defaultValue="" onChange={(e) => e.target.value && pick(e.target.value as ScenarioId)}>
              <option value="">Choose…</option>{SCENARIOS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
          {rider && <><label className="flex min-h-11 items-center gap-1.5"><input type="checkbox" className="size-5" checked={offline} onChange={(e) => toggleOffline(e.target.checked)} />Offline</label>
            <label className="flex min-h-11 items-center gap-1.5"><input type="checkbox" className="size-5" checked={banner} onChange={(e) => setBanner(e.target.checked)} data-testid="show-banner" />Update banner</label></>}
          <NavLink to="/prototype/login" className="inline-flex min-h-11 items-center underline">Login</NavLink>
          <NavLink to={rider ? "/prototype/prepare" : "/prototype/rider"} className="inline-flex min-h-11 items-center underline">{rider ? "Admin" : "Rider screen"}</NavLink>
        </div>
      )}
      <Routes>
        <Route path="login" element={<Login />} />
        <Route path="rider" element={<Rider {...ctx} offline={offline} banner={banner} queued={queued} onQueue={() => setQueued((n) => n + 1)} />} />
        <Route path="prepare" element={<Shell><Prepare {...ctx} /></Shell>} />
        <Route path="live" element={<Shell><Live {...ctx} /></Shell>} />
        <Route path="history" element={<Shell><History /></Shell>} />
        <Route path="*" element={<Navigate to={`/prototype/prepare${clean ? "?clean=1" : ""}`} replace />} />
      </Routes>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const search = useLocation().search;
  const nav = (mobile: boolean) => TABS.map((t) => (
    <li key={t.id}><NavLink to={{ pathname: `/prototype/${t.id}`, search }}
      className={({ isActive }) => `flex items-center rounded-full font-bold ${mobile ? "min-h-11 px-3.5 text-[15px]" : "min-h-[38px] px-[17px] text-base pointer-coarse:min-h-11"} ${isActive ? "bg-rw-ink text-rw-paper" : "text-rw-muted"}`}>{t.label}</NavLink></li>));
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <aside aria-label="RouteWise" className="hidden w-[200px] shrink-0 flex-col border-r-2 border-rw-line bg-rw-sidebar px-[21px] pb-6 pt-[33px] md:sticky md:top-0 md:flex md:h-dvh md:self-start">
        <Logo className="px-2 text-[24px] leading-none" />
        <nav aria-label="Workspace" className="mt-[50px]"><ul className="space-y-3.5">{nav(false)}</ul></nav>
        <p className="mt-auto px-2 text-sm font-bold text-rw-muted">Admin<span className="block text-[15px] text-rw-ink">North Campus</span></p>
      </aside>
      <header className="flex items-center justify-between gap-2 border-b-2 border-rw-line bg-rw-sidebar px-4 py-1.5 md:hidden">
        <Logo className="text-[22px] leading-none" />
        <nav aria-label="Workspace"><ul className="flex gap-0.5">{nav(true)}</ul></nav>
      </header>
      <main className="min-w-0 flex-1 px-4 pb-16 pt-6 md:px-8 md:pt-10 lg:pl-[47px] lg:pr-[60px]">{children}</main>
    </div>
  );
}
