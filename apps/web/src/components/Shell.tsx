import type { ReactNode } from "react";
import type { SessionInfo } from "../api";
import { Logo, quietButton } from "../ui/primitives";

/** The rider's frame: one phone-width column, the connection state in the header, the account at the very end. */
export default function Shell({ session, onSignOut, status, children }: { session: Pick<SessionInfo, "username" | "rider_name">; onSignOut: () => void; status?: ReactNode; children: ReactNode }) {
  return (
    <div className="rw min-h-dvh bg-rw-canvas text-rw-ink">
      <main className="mx-auto w-full max-w-[430px] px-5 pb-6 pt-5">
        <header className="flex min-h-[22px] items-start justify-between gap-3">
          <Logo className="text-[22px] leading-none" />
          <p className="max-w-[62%] text-right text-base leading-tight">{status}</p>
        </header>
        {children}
        <footer className="mt-8 flex items-center justify-between gap-3 border-t-2 border-rw-divider pt-3">
          <span className="min-w-0 truncate font-bold text-rw-muted" data-testid="whoami">{session.rider_name ?? session.username}</span>
          <button type="button" onClick={onSignOut} className={quietButton}>Log out</button>
        </footer>
      </main>
    </div>
  );
}
