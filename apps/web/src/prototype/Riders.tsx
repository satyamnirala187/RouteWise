// PROTOTYPE ONLY. Riders answers one question: who is ready? One row per rider; secondary actions sit behind More with a
// confirmation. Every action changes the in-memory prototype only: real accounts are still created with the CLI.
import { useState, type FormEvent } from "react";
import { inputClass, primaryButton, secondaryButton } from "../components/ui";
import type { Vehicle } from "../api";
import type { Ctx } from "./ctx";
import { inviteRider, patchRider, pendingOf, riderStatus, type PRider, type ProtoState } from "./model";
import { ConfirmDialog, Dialog, More, MoreMenu, ProtoNote } from "./parts";

const TEXT = { ok: "text-emerald-800", warn: "text-amber-900", bad: "text-red-800" } as const;
type Pending = { kind: "reset" | "deactivate"; rider: PRider } | null;

export default function Riders({ s, update }: Ctx) {
  const [pending, setPending] = useState<Pending>(null);
  const [inviting, setInviting] = useState(false);
  const close = () => setPending(null);
  const active = s.riders.filter((r) => r.account !== "deactivated");
  const gone = s.riders.filter((r) => r.account === "deactivated");
  const ready = active.filter((r) => riderStatus(r).tone === "ok").length;
  const confirm = () => {
    if (!pending) return;
    const { kind, rider } = pending;
    if (kind === "reset") update((x) => x, `Prototype only: no password was generated or sent to ${rider.name}.`);
    else update((x: ProtoState) => {
      const y = patchRider(x, rider.id, { account: "deactivated", inRound: false });
      return x.plan.state === "issued" ? { ...y, plan: { ...y.plan, state: "out_of_date", note: `${rider.name} was deactivated after the plan was issued.` } } : y;
    }, `Prototype only: ${rider.name} is shown as deactivated. No account was changed.`);
    close();
  };
  const pend = pending ? pendingOf(s, pending.rider.id) : 0;
  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold">Riders</h1>
        <button type="button" className={primaryButton} onClick={() => setInviting(true)}>Invite rider</button>
      </div>
      <p role="status" className="text-2xl font-semibold leading-snug">{ready} of {active.length} riders ready.</p>
      <ul aria-label="Riders" className="divide-y divide-slate-200 border-y border-slate-200" data-testid="rider-list">
        {active.map((r) => {
          const st = riderStatus(r);
          return (
            <li key={r.id} className="flex min-h-16 items-center gap-3 py-2" data-testid="rider-row" data-rider={r.name}>
              <div className="min-w-0 flex-1"><p className="text-base font-medium">{r.name}</p><p className={TEXT[st.tone]}>{st.text}</p></div>
              <MoreMenu label={`More actions for ${r.name}`} items={[
                { label: "Reset password", onSelect: () => setPending({ kind: "reset", rider: r }) },
                { label: "Deactivate", danger: true, onSelect: () => setPending({ kind: "deactivate", rider: r }) },
              ]} />
            </li>
          );
        })}
      </ul>
      {gone.length > 0 && (
        <More summary={`Deactivated (${gone.length})`}>
          <ul data-testid="deactivated-list" className="divide-y divide-slate-200">{gone.map((r) => <li key={r.id} className="py-2 text-slate-600">{r.name} · {r.username}</li>)}</ul>
        </More>
      )}
      <ProtoNote>Today rider accounts are created, reset and deactivated with the command-line tool. These controls only change this prototype.</ProtoNote>

      <ConfirmDialog open={pending?.kind === "reset"} title={`Reset password for ${pending?.rider.name ?? ""}?`} confirmLabel="Reset password (prototype)" onConfirm={confirm} onClose={close}>
        <p>A one-time password would be shown to you once, and {pending?.rider.name}'s current sessions would end.</p>
        <p><b>Prototype:</b> nothing is generated, shown or sent.</p>
      </ConfirmDialog>
      <ConfirmDialog open={pending?.kind === "deactivate"} danger title={`Deactivate ${pending?.rider.name ?? ""}?`} confirmLabel="Deactivate (prototype)" onConfirm={confirm} onClose={close}>
        <p>{pending?.rider.name} holds <b>{pend} Pending order{pend === 1 ? "" : "s"}</b> in this round.</p>
        <ul className="list-disc pl-5"><li>Their sessions would end and they could not sign in.</li><li>They would leave this round.</li>{s.plan.state === "issued" && <li>The issued plan would be marked out of date.</li>}</ul>
        <p><b>Prototype:</b> only this screen changes; no account is touched.</p>
      </ConfirmDialog>
      <InviteDialog open={inviting} onClose={() => setInviting(false)} s={s} onInvite={(n, u, v) => {
        update((x) => inviteRider(x, n, u, v), `Prototype only: ${n} is shown as invited. No invitation was sent.`); setInviting(false);
      }} />
    </div>
  );
}

function InviteDialog({ open, onClose, onInvite, s }: { open: boolean; onClose: () => void; onInvite: (name: string, username: string, v: Vehicle) => void; s: ProtoState }) {
  const [name, setName] = useState(""), [user, setUser] = useState(""), [vehicle, setVehicle] = useState<Vehicle>("scooter"), [err, setErr] = useState<string | null>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    const u = user.trim().toLowerCase();
    if (!name.trim()) return setErr("Enter the rider's name.");
    if (!/^[a-z0-9_]{3,30}$/.test(u)) return setErr("Username: 3 to 30 letters, digits or underscores.");
    if (s.riders.some((r) => r.username === u)) return setErr("That username is already taken.");
    setErr(null); onInvite(name, u, vehicle); setName(""); setUser("");
  }
  return (
    <Dialog open={open} onClose={onClose} title="Invite a rider">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <label className="block text-sm font-medium">Name<input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <label className="block text-sm font-medium">Username<input className={inputClass} value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" autoCapitalize="none" /></label>
        <label className="block text-sm font-medium">Default vehicle
          <select className={inputClass} value={vehicle} onChange={(e) => setVehicle(e.target.value as Vehicle)}><option value="scooter">Scooter</option><option value="bike">Motorbike</option></select></label>
        {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        <p className="text-xs text-slate-700"><b>Prototype:</b> no invitation or password is created or sent.</p>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} className={secondaryButton}>Cancel</button><button className={primaryButton}>Invite (prototype)</button></div>
      </form>
    </Dialog>
  );
}
