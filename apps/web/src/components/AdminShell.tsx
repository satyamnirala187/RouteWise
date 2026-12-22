import { NavLink, Outlet, useSearchParams } from "react-router";
import { Logo } from "../ui/primitives";

const MAIN = [{ to: "/admin/prepare", label: "Prepare" }, { to: "/admin/live", label: "Live" }, { to: "/admin/history", label: "History" }];
const pill = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-full px-3.5 text-[15px] font-bold md:px-[17px] md:text-base ${isActive ? "bg-rw-ink text-rw-paper" : "text-rw-muted"}`;
const quiet = "inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-rw-muted";

/** The approved admin frame: cream sidebar on a desktop, logo plus Prepare / Live / History on a phone.
 * The "Earlier screens" row is TEMPORARY (M1): the old Round setup, Plan, Import and Office & riders pages stay reachable until
 * they become drawers inside Prepare (M4/M5). It is not navigation of the approved design. */
export default function AdminShell({ onSignOut }: { onSignOut: () => void }) {
  const [params] = useSearchParams();   // round-scoped pages keep the selected round when you move between them
  const round = params.get("round");
  const withRound = (path: string) => (round ? `${path}?round=${encodeURIComponent(round)}` : path);
  const main = MAIN.map((m) => <li key={m.to}><NavLink to={withRound(m.to)} className={pill}>{m.label}</NavLink></li>);
  return (
    <div className="rw min-h-dvh bg-rw-canvas text-rw-ink md:flex">
      <header className="flex items-center justify-between gap-2 border-b-2 border-rw-line bg-rw-sidebar px-4 py-1.5 md:sticky md:top-0 md:h-dvh md:w-[200px] md:shrink-0 md:flex-col md:items-stretch md:justify-start md:gap-0 md:self-start md:border-b-0 md:border-r-2 md:px-[21px] md:pb-6 md:pt-[33px]">
        <Logo className="text-[22px] leading-none md:px-2 md:text-[24px]" />
        <nav aria-label="Main" className="md:mt-[50px]"><ul className="flex gap-0.5 md:flex-col md:gap-1.5">{main}</ul></nav>
        <div className="mt-auto hidden px-2 md:block">
          <p className="text-sm font-bold text-rw-muted">Admin<span className="block text-[15px] text-rw-ink">North Campus</span></p>
          <button type="button" onClick={onSignOut} className={`${quiet} -ml-3 mt-2`}>Log out</button>
        </div>
      </header>
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex-1 px-4 pb-10 pt-6 md:px-8 md:pt-10 lg:pl-[47px] lg:pr-[60px]">
          <Outlet />
        </main>
        <footer className="flex flex-wrap items-center gap-x-1 border-t-2 border-rw-divider px-4 py-2 md:px-8 lg:pl-[47px] lg:pr-[60px]">
          <nav aria-label="Earlier screens" className="flex flex-wrap">
            <NavLink to={withRound("/admin/round")} className={quiet}>Round setup</NavLink>
            <NavLink to={withRound("/admin/plan")} className={quiet}>Plan</NavLink>
            <NavLink to="/admin/import" className={quiet}>Import</NavLink>
            <NavLink to="/admin/settings" className={quiet}>Office &amp; riders</NavLink>
          </nav>
          <button type="button" onClick={onSignOut} className={`${quiet} ml-auto md:hidden`}>Log out</button>
        </footer>
      </div>
    </div>
  );
}
