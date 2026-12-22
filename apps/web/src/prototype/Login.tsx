// PROTOTYPE ONLY. Admin login (HANDOVER.md 6.1). Synthetic: any well-formed email and a non-empty password sign in. No password is stored.
import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { blackPill, inputClass, Logo, StatusDot } from "./parts";

export default function Login() {
  const go = useNavigate(), search = useLocation().search;
  const [email, setEmail] = useState("admin@routewise.in"), [pw, setPw] = useState("prototype"), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !pw) return setErr("Enter your email and password.");
    setErr(""); setBusy(true);
    setTimeout(() => go({ pathname: "/prototype/prepare", search }), 350);
  };
  const dash = (c: string, pos: string) => <span aria-hidden="true" className={`absolute hidden h-3 w-[60px] rounded-full md:block ${c} ${pos}`} />;
  return (
    <div className="rw relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-rw-canvas px-4 py-10 text-rw-ink">
      {dash("bg-rw-yellow", "left-[9%] top-[14%]")}{dash("bg-rw-teal", "right-[9%] top-[17%]")}{dash("bg-rw-pink", "bottom-[19%] left-[12%]")}{dash("bg-rw-blue", "bottom-[20%] right-[12%]")}
      <div className="text-center"><Logo className="block text-[34px] leading-none md:text-[40px]" /><p className="mt-1 text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] md:text-[38px]">Good deliveries start here.</p></div>
      <form onSubmit={submit} noValidate className="mt-10 w-full max-w-[467px] rounded-[22px] border-2 border-rw-ink bg-rw-card p-6 shadow-[8px_8px_0_#f3ecd9] md:px-10 md:pb-5 md:pt-8">
        <h1 className="text-[26px] font-extrabold tracking-[-0.03em]">Admin login</h1>
        <label className="mt-3 block text-[15px] font-bold text-rw-muted">Email<input className={`${inputClass} mt-1 font-normal`} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="mt-3 block text-[15px] font-bold text-rw-muted">Password<input className={`${inputClass} mt-1 font-normal`} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <p role="alert" className="mt-3 empty:hidden">{err && <StatusDot tone="red">{err}</StatusDot>}</p>
        <button className={`${blackPill} mt-5 h-[53px] w-full text-lg`} disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
        <p className="mt-2 text-center text-[15px] text-rw-muted">Prototype · synthetic data</p>
      </form>
    </div>
  );
}
