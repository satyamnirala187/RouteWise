import { useState, type FormEvent } from "react";
import type { AdminAccount } from "../api";
import { blackPill, Card, cardTitle, inputClass, outlinePill, quietButton, StatusDot } from "../ui/primitives";
import { Deactivate, PasswordField, useSend } from "./RiderAccounts";
import { Message } from "./ui";

const submit = `${blackPill} w-full disabled:opacity-40 sm:w-auto`;

/** Admin accounts: add, reset, deactivate. Every password set here is temporary: the admin replaces it at the next log-in. */
export default function AdminAccounts({ admins, onReload, onUnauthorized }: { admins: AdminAccount[]; onReload: () => void; onUnauthorized: () => void }) {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { note, setNote, busy, send } = useSend(onUnauthorized);

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    send<AdminAccount>("/api/admin/admins", "POST", Object.fromEntries(new FormData(e.currentTarget)), (a) => {
      setAdding(false); onReload();
      return { kind: "ok", text: `${a.username} added.` };
    });
  }
  function reset(e: FormEvent<HTMLFormElement>, a: AdminAccount) {
    e.preventDefault();
    const form = e.currentTarget;
    send<AdminAccount>(`/api/admin/admins/${a.id}/password`, "PUT", Object.fromEntries(new FormData(form)), () => {
      form.reset(); onReload();
      return { kind: "ok", text: `Temporary password set. ${a.username} is signed out.` };
    });
  }
  const deactivate = (a: AdminAccount) => send<AdminAccount>(`/api/admin/admins/${a.id}/deactivate`, "POST", undefined, () => {
    onReload();
    return { kind: "ok", text: `${a.username} deactivated.` };
  });

  return (
    <Card rule="blue" className="p-5 pt-6" label="Admins">
      <div className="flex items-center justify-between gap-3">
        <h2 className={cardTitle}>Admins</h2>
        {!adding && <button type="button" className={outlinePill} onClick={() => { setAdding(true); setNote(null); }}>Add admin</button>}
      </div>
      {adding && (
        <form onSubmit={add} className="mt-3 border-b-2 border-rw-divider pb-5" aria-label="Add admin">
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
            <label className="block text-base font-bold">Username
              <input name="username" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} required pattern="[A-Za-z0-9._\-]{3,64}" title="3 to 64 letters, numbers, dots, dashes or underscores" className={`${inputClass} mt-1 font-normal`} />
            </label>
            <PasswordField label="Temporary password" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button disabled={busy} className={submit}>Add admin</button>
            <button type="button" className={quietButton} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
      <div className="mt-3 empty:hidden"><Message note={note} /></div>
      <ul className="mt-2 divide-y divide-rw-divider">
        {admins.map((a) => (
          <li key={a.id} className="py-2" data-testid="admin-account">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[17px] font-extrabold leading-tight">{a.username}</span>
                {a.account_active && a.temporary_password && <span className="block text-sm text-rw-muted">Temporary password</span>}
              </span>
              <StatusDot tone={a.account_active ? "green" : "amber"}>{a.account_active ? "Active" : "Deactivated"}</StatusDot>
              {a.account_active && <button type="button" className={`${quietButton} underline`} aria-expanded={openId === a.id} aria-label={`Edit ${a.username}`}
                onClick={() => { setOpenId(openId === a.id ? null : a.id); setNote(null); }}>Edit</button>}
            </div>
            {openId === a.id && a.account_active && (
              <div className="space-y-4 pb-3 pt-3">
                <form onSubmit={(e) => reset(e, a)} className="grid gap-x-4 sm:grid-cols-[1fr_auto]" aria-label="Reset password">
                  <PasswordField label="Temporary password" />
                  <button disabled={busy} className={`${submit} sm:mt-7 sm:h-12`}>Reset password</button>
                </form>
                <Deactivate name={a.username} text="They are signed out now." busy={busy} onYes={() => deactivate(a)} onAsk={() => setNote(null)} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
