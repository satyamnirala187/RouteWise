import { useState, type FormEvent } from "react";
import { ApiError, login, type SessionInfo } from "../api";
import { blackPill, inputClass, Logo, StatusDot } from "../ui/primitives";

const DASH = [["bg-rw-yellow", "left-[9%] top-[14%]"], ["bg-rw-teal", "right-[9%] top-[17%]"], ["bg-rw-pink", "bottom-[19%] left-[12%]"], ["bg-rw-blue", "bottom-[20%] right-[12%]"]];

export default function LoginPage({ onSignedIn }: { onSignedIn: (s: SessionInfo) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await login(username, password));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the server.");
    } finally {
      setBusy(false);
      setPassword("");
    }
  }

  return (
    <div className="rw relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-rw-canvas px-4 py-10 text-rw-ink">
      {DASH.map(([colour, place]) => <span key={place} aria-hidden="true" className={`absolute hidden h-3 w-[60px] rounded-full md:block ${colour} ${place}`} />)}
      <div className="text-center">
        <Logo className="block text-[34px] leading-none md:text-[40px]" />
        <p className="mt-1 text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] md:text-[38px]">Good deliveries start here.</p>
      </div>
      <form onSubmit={submit} className="mt-10 w-full max-w-[467px] rounded-[22px] border-2 border-rw-ink bg-rw-card p-6 shadow-[8px_8px_0_#f3ecd9] md:px-10 md:py-8">
        <h1 className="text-[26px] font-extrabold tracking-[-0.03em]">Log in</h1>
        <label className="mt-3 block text-[15px] font-bold text-rw-muted">
          Username
          <input name="username" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} className={`${inputClass} mt-1 font-normal`} />
        </label>
        <label className="mt-3 block text-[15px] font-bold text-rw-muted">
          Password
          <input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} mt-1 font-normal`} />
        </label>
        {error && <p role="alert" className="mt-3"><StatusDot tone="red">{error}</StatusDot></p>}
        <button type="submit" disabled={busy} className={`${blackPill} mt-5 h-[53px] w-full text-lg disabled:opacity-60`}>{busy ? "Logging in…" : "Log in"}</button>
      </form>
    </div>
  );
}
