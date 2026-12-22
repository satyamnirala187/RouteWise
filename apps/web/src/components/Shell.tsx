import { NavLink, Outlet } from "react-router";
import type { SessionInfo } from "../api";

const link = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-medium ${isActive ? "bg-white/15 text-white" : "text-white/80 hover:text-white"}`;

/** The rider's frame (restyled in M6). The admin has its own, AdminShell. */
export default function Shell({ session, onSignOut }: { session: SessionInfo; onSignOut: () => void }) {
  return (
    <div className="min-h-dvh">
      <header className="bg-brand-700 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
          <span className="mr-2 text-lg font-semibold">RouteWise</span>
          <nav className="flex gap-1" aria-label="Main">
            <NavLink to="/rider" end className={link}>My deliveries</NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden sm:inline" data-testid="whoami">
              {session.rider_name ?? session.username} · Rider
            </span>
            <button type="button" onClick={onSignOut}
              className="min-h-11 rounded-md bg-white/15 px-3 py-2 font-medium hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-white">
              Log out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5">
        <Outlet />
      </main>
    </div>
  );
}
