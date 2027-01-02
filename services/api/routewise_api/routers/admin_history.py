"""Admin-only History: the last 15 rounds, newest first, one round's deliveries, and the photo that proves a delivery. Read-only.

Returns only what the page shows: time, customer name, rider name, status, why an order was not delivered, and when and where its photo was taken. No contact
number, customer location, link or instructions."""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session as DBSession

from ..deps import get_db, get_now, require_admin
from ..history import HISTORY_LIMIT, MAX_QUERY, MAX_ROWS, clock_time, like_pattern, photo_view, round_label, round_matches
from ..models import NOT_DELIVERED, Assignment, DeliveryPhoto, DeliveryRound, Order, Rider

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

# Bounded, and no NUL (PostgreSQL refuses it): rejected with 422, never truncated or passed through.
Search = Query(default="", max_length=MAX_QUERY, pattern=r"^[^\x00]*$")


def _name_clause(q: str):
    p = like_pattern(q)
    return or_(Order.customer_name.ilike(p, escape="\\"), Rider.display_name.ilike(p, escape="\\"))


def _latest(db: DBSession) -> list[DeliveryRound]:
    return list(db.scalars(select(DeliveryRound).order_by(DeliveryRound.created_at.desc(), DeliveryRound.id.desc()).limit(HISTORY_LIMIT)))


def _counts(db: DBSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int, int]]:
    rows = db.execute(select(Order.round_id, func.count(Order.id), func.count(Order.id).filter(Order.status == "Completed"),
                             func.count(Order.id).filter(Order.status == NOT_DELIVERED))
                      .where(Order.round_id.in_(ids)).group_by(Order.round_id)).all()
    return {rid: tuple(counts) for rid, *counts in rows}


def _round_view(r: DeliveryRound, now: datetime, counts: dict) -> dict:
    label, date_text = round_label(r.created_at, now)
    n, done, not_delivered = counts.get(r.id, (0, 0, 0))
    return {"id": str(r.id), "label": label, "orders": n, "completed": done, "not_delivered": not_delivered, "_date": date_text}


@router.get("/history")
def history(q: str = Search, db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> list[dict]:
    q = " ".join(q.split())
    rounds = _latest(db)
    counts = _counts(db, [r.id for r in rounds])
    views = [_round_view(r, now, counts) for r in rounds]
    if q:
        by_rows = set(db.scalars(select(Order.round_id).outerjoin(Assignment, Assignment.order_id == Order.id)
                                 .outerjoin(Rider, Rider.id == Assignment.rider_id)
                                 .where(Order.round_id.in_([r.id for r in rounds]), _name_clause(q)).distinct()))
        views = [v for v in views if round_matches(v["label"], v["_date"], q) or uuid.UUID(v["id"]) in by_rows]
    return [{k: v for k, v in view.items() if k != "_date"} for view in views]


@router.get("/history/{round_id}/deliveries")
def deliveries(round_id: uuid.UUID, q: str = Search, db: DBSession = Depends(get_db, scope="function"),
               now: datetime = Depends(get_now)) -> dict:
    q = " ".join(q.split())
    rounds = _latest(db)
    rnd = next((r for r in rounds if r.id == round_id), None)
    if rnd is None:  # a round outside the last 15 is not part of History
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")
    view = _round_view(rnd, now, _counts(db, [rnd.id]))
    query = (select(Order.id, Order.customer_name, Order.status, Order.completed_at, Rider.display_name, Order.not_delivered_reason,
                    DeliveryPhoto.taken_at, DeliveryPhoto.lat, DeliveryPhoto.lng, DeliveryPhoto.accuracy_m)
             .outerjoin(Assignment, Assignment.order_id == Order.id).outerjoin(Rider, Rider.id == Assignment.rider_id)
             .outerjoin(DeliveryPhoto, DeliveryPhoto.order_id == Order.id).where(Order.round_id == rnd.id))
    if q and not round_matches(view["label"], view["_date"], q):
        query = query.where(_name_clause(q))
    rows = db.execute(query.order_by(Order.completed_at.asc().nulls_last(), Order.order_code).limit(MAX_ROWS + 1)).all()
    return {"round": {k: v for k, v in view.items() if k != "_date"},
            "truncated": len(rows) > MAX_ROWS,
            "rows": [{"id": str(r.id), "time": clock_time(r.completed_at), "customer": r.customer_name, "rider": r.display_name, "status": r.status,
                      "reason": r.not_delivered_reason, "photo": photo_view(r)} for r in rows[:MAX_ROWS]]}


@router.get("/orders/{order_id}/photo")
def delivery_photo(order_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function")) -> Response:
    image = db.scalar(select(DeliveryPhoto.image).where(DeliveryPhoto.order_id == order_id))
    if image is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No photo")
    return Response(image, media_type="image/jpeg")
