import { useEffect, useState } from "react";
import { KIND_LABEL, VEHICLE_LABEL, type DeliveryRoundSummary, type DeliveryView, type SessionInfo } from "../api";
import { enablePush } from "../push";
import { blackPill, outlinePill, StatusDot } from "../ui/primitives";
import { useSend } from "./RiderAccounts";
import { Message } from "./ui";

// What a rider does before the first stop: go Online, answer an offered round, take the goods. All three need a connection.

/** The rider's own switch. Only an Online rider is offered a round; rounds they are in do not change. */
export function Availability({ session, online, onChange, onUnauthorized }: { session: SessionInfo; online: boolean; onChange: (online: boolean) => void; onUnauthorized: () => void }) {
  const [push, setPush] = useState<boolean | null>(null);
  const { note, busy, send } = useSend(onUnauthorized);
  const key = session.push_key ?? "";
  useEffect(() => { if (session.online) void enablePush(key, false).then(setPush); }, [session.online, key]);   // this log-in's phone
  const change = () => send<{ online: boolean }>("/api/rider/availability", "PUT", { online: !online }, (r) => {
    onChange(r.online);
    if (r.online) void enablePush(key, true).then(setPush);
    return null;
  });
  return (
    <section aria-label="New rounds" data-testid="availability" className="mt-8">
      <div className="flex min-h-12 items-center justify-between gap-3">
        <span className="text-[17px] font-extrabold">New rounds</span>
        <button type="button" role="switch" aria-checked={online} aria-label="Online for new rounds" disabled={busy} onClick={change}
          className={`${outlinePill} ${online ? "border-rw-tealdark/40 bg-rw-teal" : ""}`}>{online ? "Online" : "Offline"}</button>
      </div>
      {online && push === false && <p><StatusDot tone="amber">Notifications off</StatusDot></p>}
      <Message note={note} />
    </section>
  );
}

/** Every round that waits for this rider's answer. */
export function Offers({ rounds, onAnswered, onUnauthorized }: { rounds: DeliveryRoundSummary[]; onAnswered: (accepted: string | null) => void; onUnauthorized: () => void }) {
  return <div aria-live="polite">{rounds.map((r) => <OfferCard key={r.round_id} round={r} onAnswered={onAnswered} onUnauthorized={onUnauthorized} />)}</div>;
}

function OfferCard({ round, onAnswered, onUnauthorized }: { round: DeliveryRoundSummary; onAnswered: (accepted: string | null) => void; onUnauthorized: () => void }) {
  const { note, busy, send } = useSend(onUnauthorized);
  const offer = round.offer!;
  const answer = (accept: boolean) => send(`/api/rider/rounds/${round.round_id}/offer`, "POST", { accept }, () => { onAnswered(accept ? round.round_id : null); return null; });
  return (
    <section aria-label="New round" data-testid="offer" data-round={round.round_id} className="mt-5 rounded-[18px] border-2 border-rw-ink bg-rw-yellow p-4">
      <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.03em]">New round{offer.place && ` · Place ${offer.place}`}</h2>
      <p className="mt-1 text-[17px] font-bold">Start {KIND_LABEL[offer.start]} · {VEHICLE_LABEL[offer.vehicle]} · up to {offer.capacity} orders</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button type="button" className={outlinePill} disabled={busy} onClick={() => answer(false)}>Reject</button>
        <button type="button" className={`${blackPill} min-h-12 disabled:opacity-40`} disabled={busy} onClick={() => answer(true)}>Accept</button>
      </div>
      <div className="mt-3 empty:hidden"><Message note={note} /></div>
    </section>
  );
}

/** Shown from the moment the route is issued until the rider has the goods. It never holds up a delivery. */
export function Pickup({ view, disabled, onDone, onUnauthorized }: { view: DeliveryView; disabled: boolean; onDone: () => void; onUnauthorized: () => void }) {
  const { note, busy, send } = useSend(onUnauthorized);
  const open = view.sequence.flatMap((s) => s.orders).length + view.unsequenced.length + view.postponed.length;
  if (!view.plan || !view.setup || view.setup.pickup.at || open === 0) return null;
  return (
    <div data-testid="pickup" className="py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[17px] font-extrabold">{open + view.completed.length} orders · {KIND_LABEL[view.setup.pickup.kind]}</span>
        <button type="button" className={outlinePill} disabled={busy || disabled} onClick={() => send(`/api/rider/rounds/${view.round_id}/pickup`, "POST", undefined, () => { onDone(); return null; })}>Picked up</button>
      </div>
      <Message note={note} />
    </div>
  );
}
