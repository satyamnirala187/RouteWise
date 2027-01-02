"""Admin-only Live: one round's progress at a glance. Read-only.

Returns counts, per-rider progress, attention reasons, and when and where each delivery photo was taken, by order code. No other device
position (none is ever stored), no customer name, contact, location or instructions, and no rider destination."""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DBSession

from ..deps import get_db, get_now, require_admin
from ..history import clock_time, photo_view, round_label
from ..models import NOT_DELIVERED, OPEN_STATUSES, Assignment, DeliveryPhoto, DeliveryRound, Order, PlanningRun, Rider, RoundRider, RoutePlan
from ..planning import plan_validity
from ..riders import confirmation_state

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

FAILED_RUN_STATES = ("failed", "interrupted")   # an interrupted run (the server stopped mid-solve) produced no plan, like a failed one


@router.get("/rounds/{round_id}/live")
def live(round_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    rnd = db.get(DeliveryRound, round_id, populate_existing=True)
    if rnd is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")

    by_status = dict(db.execute(select(Order.status, func.count(Order.id)).where(Order.round_id == round_id).group_by(Order.status)).all())
    total = sum(by_status.values())

    # Per rider: orders held, completed, postponed, still open. Orders nobody holds yet appear in the totals only.
    held = {rid: counts for rid, *counts in db.execute(
        select(Assignment.rider_id, func.count(Order.id), func.count(Order.id).filter(Order.status == "Completed"),
               func.count(Order.id).filter(Order.status == "Postponed"), func.count(Order.id).filter(Order.status.in_(OPEN_STATUSES)))
        .join(Order, Order.id == Assignment.order_id).where(Order.round_id == round_id).group_by(Assignment.rider_id)).all()}
    unheld_postponed = db.scalar(select(func.count(Order.id)).outerjoin(Assignment, Assignment.order_id == Order.id)
                                 .where(Order.round_id == round_id, Order.status == "Postponed", Assignment.order_id.is_(None))) or 0
    setups = {rr.rider_id: rr for rr in db.scalars(select(RoundRider).where(RoundRider.round_id == round_id))}
    names = dict(db.execute(select(Rider.id, Rider.display_name).where(Rider.id.in_(set(held) | {r for r, s in setups.items() if s.participating}))).all())

    riders, attention = [], []
    for rid in sorted(names, key=lambda r: (names[r].lower(), str(r))):
        n, done, post, still_open = held.get(rid, (0, 0, 0, 0))
        state = "idle" if n == 0 else "complete" if still_open == 0 else "delivering"
        rr = setups.get(rid)
        riders.append({"id": str(rid), "name": names[rid], "done": done, "total": n, "state": state,
                       "picked_up": clock_time(rr.picked_up_at) if rr is not None else None})
        if rr is not None and rr.participating and confirmation_state(rr) == "outdated":
            attention.append({"code": "endpoint_outdated", "rider": names[rid], "count": None})
        if post:
            attention.append({"code": "postponed", "rider": names[rid], "count": post})
    if unheld_postponed:
        attention.append({"code": "postponed", "rider": None, "count": unheld_postponed})

    plan = db.scalar(select(RoutePlan).where(RoutePlan.round_id == round_id, RoutePlan.is_current.is_(True)))
    if plan is not None and plan_validity(plan, rnd)["out_of_date"]:
        attention.insert(0, {"code": "stale_route", "rider": None, "count": None})
    last_run = db.scalar(select(PlanningRun.state).where(PlanningRun.round_id == round_id, PlanningRun.scope == "round")
                         .order_by(PlanningRun.requested_at.desc(), PlanningRun.id.desc()).limit(1))
    if last_run in FAILED_RUN_STATES:
        attention.insert(0, {"code": "run_failed", "rider": None, "count": None})

    photos = db.execute(select(Order.id, Order.order_code, Rider.display_name, DeliveryPhoto.taken_at, DeliveryPhoto.lat, DeliveryPhoto.lng, DeliveryPhoto.accuracy_m)
                        .join(DeliveryPhoto, DeliveryPhoto.order_id == Order.id).join(Rider, Rider.id == DeliveryPhoto.rider_id)
                        .where(Order.round_id == round_id).order_by(DeliveryPhoto.taken_at.desc(), Order.order_code)).all()

    return {"generated_at": now.isoformat(), "round": {"id": str(rnd.id), "label": round_label(rnd.created_at, now)[0]},
            "totals": {"orders": total, "completed": by_status.get("Completed", 0), "pending": by_status.get("Pending", 0),
                       "not_delivered": by_status.get(NOT_DELIVERED, 0)},
            "riders": riders, "attention": attention,
            "photos": [{"id": str(p.id), "order_code": p.order_code, "rider": p.display_name, "photo": photo_view(p)} for p in photos]}
