"""Deletes customer details 30 days after a round is finished (D10), and delivery photos 15 days after they arrived (owner,
2027-01-02), whatever the state of their round. Run nightly: `python -m routewise_api.cli purge`.

A round is due when every order is Completed or Not delivered and nothing about its orders changed for 30 days. A round with a Pending or
Postponed order is never due. There is deliberately no API endpoint, no force option and no way to pass another age."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session as DBSession

from .models import OPEN_STATUSES, DeliveryPhoto, DeliveryRound, ImportBatch, Order, RiderEndpoint
from .riders import PRIVATE_KINDS, lock_round

KEEP = timedelta(days=30)
KEEP_PHOTOS = timedelta(days=15)
DELETED_NOTE = "Customer details deleted after 30 days"


def _old_rounds(now: datetime):
    return select(DeliveryRound.id).where(DeliveryRound.purged_at.is_(None), DeliveryRound.created_at <= now - KEEP).order_by(DeliveryRound.created_at)


def _with_order(*conditions):
    return select(Order.id).where(Order.round_id == DeliveryRound.id, *conditions).exists()


def _due(now: datetime):
    cutoff = now - KEEP
    return _old_rounds(now).where(~_with_order(or_(Order.status.in_(OPEN_STATUSES), Order.updated_at > cutoff, Order.completed_at > cutoff)))


def _purge_round(db: DBSession, round_id, now: datetime) -> int | None:
    """One round, in the caller's transaction. Locks in the application's order (import, orders, round), then decides again."""
    db.execute(select(ImportBatch.id).where(ImportBatch.round_id == round_id).with_for_update())
    db.execute(select(Order.id).where(Order.round_id == round_id).order_by(Order.id).with_for_update(key_share=True))
    rnd = lock_round(db, round_id)
    if rnd is None or db.scalar(_due(now).where(DeliveryRound.id == round_id)) is None:
        return None   # changed, or purged by another run, since it was listed
    n = db.execute(update(Order).where(Order.round_id == round_id).values(
        customer_name=Order.order_code, product="", contact="", instructions=None, not_delivered_reason=None, location_link="",   # History shows the order code
        location_state="needs_correction", location_source=None, location_note=DELETED_NOTE, lat=None, lng=None, building_id=None)).rowcount
    db.execute(delete(RiderEndpoint).where(RiderEndpoint.round_id == round_id, RiderEndpoint.kind.in_(PRIVATE_KINDS)))
    db.execute(delete(DeliveryPhoto).where(DeliveryPhoto.order_id.in_(select(Order.id).where(Order.round_id == round_id))))   # one that arrived late
    db.execute(update(ImportBatch).where(ImportBatch.round_id == round_id).values(filename="", summary={}, rows=None))
    rnd.name = rnd.name.partition(" — ")[0]   # the file name follows the dash, and may name a customer
    rnd.purged_at = now
    return n


def purge(db: DBSession, now: datetime) -> tuple[list[tuple], list[tuple]]:
    """Returns (purged, kept): (round id, orders) per purged round, (round id, created_at) per old round kept because it is
    unfinished. Each round is its own transaction, so an interrupted run is simply repeated."""
    # Uploads nobody saved: the rows go once the preview has expired (it can no longer be saved), the file name after 30 days.
    db.execute(update(ImportBatch).where(ImportBatch.state == "preview", ImportBatch.expires_at < now).values(state="discarded", rows=None))
    db.execute(update(ImportBatch).where(ImportBatch.state == "discarded", ImportBatch.created_at <= now - KEEP).values(filename="", summary={}))
    db.execute(delete(DeliveryPhoto).where(DeliveryPhoto.received_at <= now - KEEP_PHOTOS))
    db.commit()
    purged = []
    for round_id in db.scalars(_due(now)).all():
        n = _purge_round(db, round_id, now)
        db.commit()
        if n is not None:
            purged.append((round_id, n))
    kept = db.execute(_old_rounds(now).add_columns(DeliveryRound.created_at).where(_with_order(Order.status.in_(OPEN_STATUSES)))).all()
    return purged, [tuple(k) for k in kept]
