import { useState, type ReactNode } from "react";
import type { SessionInfo } from "../api";
import { blackPill, Logo, outlinePill, quietButton, Sheet } from "../ui/primitives";

/** The rider's frame: one phone-width column, the connection state in the header, the account at the very end. */
export default function Shell({ session, onSignOut, status, queued = 0, onSync, children }: { session: Pick<SessionInfo, "username" | "rider_name">; onSignOut: () => void; status?: ReactNode; queued?: number; onSync?: () => void; children: ReactNode }) {
  const [leaving, setLeaving] = useState(false);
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
          <button type="button" onClick={() => (queued > 0 ? setLeaving(true) : onSignOut())} className={quietButton}>Log out</button>
        </footer>
        <Sheet open={leaving} onClose={() => setLeaving(false)} title={queued === 1 ? "1 update not sent" : `${queued} updates not sent`} variant="sheet">
          <p className="mt-3 text-rw-muted">Not sent until you log in on this phone again.</p>
          <div className="mt-5 grid gap-2">
            <button type="button" className={`${blackPill} min-h-12`} onClick={() => { setLeaving(false); onSync?.(); }}>Sync now</button>
            <button type="button" className={outlinePill} onClick={onSignOut}>Log out</button>
          </div>
        </Sheet>
      </main>
    </div>
  );
}
