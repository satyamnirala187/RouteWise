import { blackPill, Logo } from "../ui/primitives";

/** The server could not be reached (or did not give a readable answer) when the app started. This is NOT a sign-out: we do not
 * know the session state, so nothing is signed out and no session is assumed. Deliveries are not kept on this device yet. */
export default function ConnectPage({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rw flex min-h-dvh flex-col items-center justify-center bg-rw-canvas px-4 py-10 text-rw-ink">
      <Logo className="text-[34px] leading-none" />
      <div role="status" data-testid="connect-screen" className="mt-8 w-full max-w-[467px] rounded-[22px] border-2 border-rw-ink bg-rw-card p-6">
        <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.03em]">Connect to load your deliveries</h1>
        <p className="mt-3 text-rw-muted">RouteWise cannot reach the server. Your deliveries are not saved on this device. You have not been signed out.</p>
        <button type="button" onClick={onRetry} className={`${blackPill} mt-5 h-[53px] w-full text-lg`}>Try again</button>
      </div>
    </div>
  );
}
