import { useState, type FormEvent, type ReactNode } from "react";
import { ApiError, login, replaceTemporaryPassword, type SessionInfo } from "../api";
import { PasswordField } from "../components/RiderAccounts";
import { blackPill, inputClass, Logo, quietButton, StatusDot } from "../ui/primitives";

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
    <Frame onSubmit={submit} title="Log in">
      <label className="mt-3 block text-[15px] font-bold text-rw-muted">
        Username
        <input name="username" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} className={`${inputClass} mt-1 font-normal`} />
      </label>
      <label className="mt-3 block text-[15px] font-bold text-rw-muted">
        Password
        <input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} mt-1 font-normal`} />
      </label>
      {error && <p role="alert" className="mt-3"><StatusDot tone="red">{error}</StatusDot></p>}
      <button type="submit" disabled={busy} className={submitPill}>{busy ? "Logging in…" : "Log in"}</button>
    </Frame>
  );
}

const submitPill = `${blackPill} mt-5 h-[53px] w-full text-lg disabled:opacity-60`;

/** An admin signed in with a temporary password: nothing else opens until they choose their own. */
export function NewPasswordPage({ onDone, onSignOut, onUnauthorized }: { onDone: (s: SessionInfo) => void; onSignOut: () => void; onUnauthorized: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password"));
    setBusy(true);
    setError(null);
    try {
      onDone(await replaceTemporaryPassword(password));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return onUnauthorized();
      setError(err instanceof ApiError ? err.message : "Could not reach the server.");
      setBusy(false);
    }
  }

  return (
    <Frame onSubmit={submit} title="Choose your password">
      <p className="mb-3 mt-1 text-rw-muted">Your password is temporary.</p>
      <PasswordField label="New password" />
      {error && <p role="alert" className="mt-1"><StatusDot tone="red">{error}</StatusDot></p>}
      <button type="submit" disabled={busy} className={submitPill}>Save password</button>
      <button type="button" onClick={onSignOut} className={`${quietButton} mt-2`}>Log out</button>
    </Frame>
  );
}

function Frame({ title, onSubmit, children }: { title: string; onSubmit: (e: FormEvent<HTMLFormElement>) => void; children: ReactNode }) {
  return (
    <div className="rw relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-rw-canvas px-4 py-10 text-rw-ink">
      {DASH.map(([colour, place]) => <span key={place} aria-hidden="true" className={`absolute hidden h-3 w-[60px] rounded-full md:block ${colour} ${place}`} />)}
      <div className="text-center">
        <Logo className="block text-[34px] leading-none md:text-[40px]" />
        <p className="mt-1 text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] md:text-[38px]">Good deliveries start here.</p>
      </div>
      <form onSubmit={onSubmit} className="mt-10 w-full max-w-[467px] rounded-[22px] border-2 border-rw-ink bg-rw-card p-6 shadow-[8px_8px_0_#f3ecd9] md:px-10 md:py-8">
        <h1 className="text-[26px] font-extrabold tracking-[-0.03em]">{title}</h1>
        {children}
      </form>
    </div>
  );
}
