"""Admin endpoints for Phase 2A: Office/Warehouse, rider profiles and per-round rider setup;
rider accounts (M7): create, set password, deactivate, reactivate; and admin accounts: create, reset, deactivate.
The rider endpoints take a rider id and the admin endpoints refuse any other role, so neither reaches the other kind.
There is no endpoint that
selects or confirms a destination for a rider, and no admin response carries Home/Custom
destination coordinates (see riders.py for the confirmation and locking rules)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, StrictInt, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session as DBSession

from .. import push
from ..accounts import LastAdminError, create_user, deactivate_user, reactivate_user, set_password
from ..config import Settings
from ..deps import CurrentUser, get_db, get_now, get_settings, require_admin
from ..locations import manual_pin
from ..models import MAX_CAPACITY, OPEN_STATUSES, DeliveryRound, Depot, Order, Place, Rider, RiderEndpoint, RoundRider, User
from ..riders import (
    DEPOT_NAMES,
    admin_round_rider_view,
    bump_config,
    bump_round_input,
    depot_users,
    depot_view,
    is_confirmed,
    lock_depots_shared,
    lock_round,
    lock_round_rider,
    rider_profile_view,
)
from ..security import Password

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

Vehicle = Literal["scooter", "bike"]
StartKind = Literal["office", "warehouse"]
Capacity = Annotated[StrictInt, Field(ge=1, le=MAX_CAPACITY)]
Username = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[A-Za-z0-9._-]{3,64}$")]


# ------------------------------------------------------------------ Office and Warehouse


class DepotIn(BaseModel):
    version: StrictInt | None = None  # None creates the depot; otherwise the version being edited
    label: str = Field(min_length=1, max_length=100)
    lat: float
    lng: float


@router.get("/depots")
def list_depots(db: DBSession = Depends(get_db, scope="function"), settings: Settings = Depends(get_settings)) -> dict:
    depots = {d.kind: d for d in db.scalars(select(Depot)).all()}
    return {k: depot_view(depots[k], settings.service_area) if k in depots else None for k in DEPOT_NAMES}


@router.put("/depots/{kind}")
def set_depot(kind: StartKind, body: DepotIn, current: CurrentUser = Depends(require_admin),
              db: DBSession = Depends(get_db, scope="function"), settings: Settings = Depends(get_settings),
              now: datetime = Depends(get_now)) -> dict:
    label = body.label.strip()
    if not label:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "label is required")
    loc = manual_pin(body.lat, body.lng)
    if not loc.resolved:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, loc.note)
    if not settings.service_area.contains(loc.lat, loc.lng):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            f"The {DEPOT_NAMES[kind]} must be inside the DU North Campus service area")
    depot = db.get(Depot, kind, with_for_update=True, populate_existing=True)
    if body.version is None:
        if depot is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, f"The {DEPOT_NAMES[kind]} already exists; reload and edit it")
        created = db.scalar(pg_insert(Depot).values(kind=kind, label=label, lat=loc.lat, lng=loc.lng,
                                                    updated_by=current.user.id, updated_at=now)
                            .on_conflict_do_nothing(index_elements=["kind"]).returning(Depot.kind))
        if created is None:  # another admin created it first
            raise HTTPException(status.HTTP_409_CONFLICT, f"The {DEPOT_NAMES[kind]} already exists; reload and edit it")
        depot = db.get(Depot, kind, with_for_update=True, populate_existing=True)
        moved = True
    else:
        if depot is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"The {DEPOT_NAMES[kind]} has not been set yet")
        if depot.version != body.version:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                f"The {DEPOT_NAMES[kind]} changed since you opened it; reload and try again")
        moved = (depot.lat, depot.lng) != (loc.lat, loc.lng)
        depot.label, depot.lat, depot.lng = label, loc.lat, loc.lng
        depot.version += 1
        depot.updated_by, depot.updated_at = current.user.id, now
    invalidated = 0
    if moved:
        # Riders whose start or destination uses this depot confirmed its old coordinates.
        # Locking order: this depot (held) → their rounds → their round-rider rows.
        round_ids = sorted({rr.round_id for rr in depot_users(db, kind)})
        for round_id in round_ids:
            lock_round(db, round_id)
        # Config writers hold this depot FOR SHARE first, so the set cannot change under our lock.
        affected = depot_users(db, kind)
        for rr in affected:
            rr = lock_round_rider(db, rr.round_id, rr.rider_id)
            invalidated += is_confirmed(rr) and rr.participating
            bump_config(db, rr, now, bump_round=False)
        for round_id in sorted({rr.round_id for rr in affected}):  # each round's planning input advances once
            bump_round_input(db, round_id)
    view = depot_view(depot, settings.service_area)
    view["confirmations_invalidated"] = int(invalidated)
    return view


# ------------------------------------------------------------------ rider profiles


class RiderPatch(BaseModel):
    version: StrictInt
    display_name: str | None = Field(default=None, min_length=1, max_length=100)
    default_vehicle: Vehicle | None = None
    place: Place | None = None


@router.get("/riders")
def list_riders(db: DBSession = Depends(get_db, scope="function")) -> list[dict]:
    rows = db.execute(select(Rider, User).join(User, User.id == Rider.user_id).order_by(Rider.display_name, Rider.id)).all()
    return [rider_profile_view(r, u) for r, u in rows]


@router.patch("/riders/{rider_id}")
def edit_rider(rider_id: uuid.UUID, body: RiderPatch, db: DBSession = Depends(get_db, scope="function")) -> dict:
    """Profile only (name, default vehicle for new round setups, place). Round setups are unchanged,
    so no rider has to confirm again because of a profile edit."""
    rider = db.get(Rider, rider_id, with_for_update=True, populate_existing=True)
    if rider is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rider not found")
    if rider.version != body.version:
        raise HTTPException(status.HTTP_409_CONFLICT, "This rider changed since you opened it; reload and try again")
    if body.display_name is not None:
        name = body.display_name.strip()
        if not name:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "display name is required")
        rider.display_name = name
    if body.default_vehicle is not None:
        rider.vehicle = body.default_vehicle
    if body.place is not None and body.place != rider.place:
        if db.scalar(select(RoundRider.round_id)
                     .join(DeliveryRound, DeliveryRound.id == RoundRider.round_id).join(Order, Order.round_id == DeliveryRound.id)
                     .where(RoundRider.rider_id == rider_id, RoundRider.participating, DeliveryRound.place.is_not(None),
                            Order.status.in_(OPEN_STATUSES)).limit(1)):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                f"{rider.display_name} is in an unfinished Place {rider.place} round; remove them from it first")
        rider.place = body.place
    rider.version += 1
    return rider_profile_view(rider, db.get(User, rider.user_id))


# ------------------------------------------------------------------ rider accounts


class RiderIn(BaseModel):
    username: Username
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    default_vehicle: Vehicle
    place: Place
    password: Password


class PasswordIn(BaseModel):
    password: Password


def _rider_or_404(db: DBSession, rider_id: uuid.UUID) -> Rider:
    rider = db.get(Rider, rider_id)
    if rider is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rider not found")
    return rider


@router.post("/riders", status_code=status.HTTP_201_CREATED)
def create_rider(body: RiderIn, current: CurrentUser = Depends(require_admin), db: DBSession = Depends(get_db, scope="function"),
                 now: datetime = Depends(get_now)) -> dict:
    user_id = create_user(db, body.username, "rider", body.password.get_secret_value(), now, actor_id=current.user.id,
                          name=body.display_name, vehicle=body.default_vehicle, place=body.place)
    if user_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is taken")
    return rider_profile_view(db.scalar(select(Rider).where(Rider.user_id == user_id)), db.get(User, user_id))


@router.put("/riders/{rider_id}/password")
def set_rider_password(rider_id: uuid.UUID, body: PasswordIn, current: CurrentUser = Depends(require_admin),
                       db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    set_password(db, _rider_or_404(db, rider_id).user_id, body.password.get_secret_value(), now, actor_id=current.user.id)
    return {"ok": True}


@router.post("/riders/{rider_id}/deactivate")
def deactivate_rider(rider_id: uuid.UUID, current: CurrentUser = Depends(require_admin),
                     db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    user_id = _rider_or_404(db, rider_id).user_id
    done = deactivate_user(db, user_id, now, actor_id=current.user.id)
    return {**rider_profile_view(db.get(Rider, rider_id), db.get(User, user_id)), "rounds_invalidated": len(done.rounds_invalidated)}


@router.post("/riders/{rider_id}/reactivate")
def reactivate_rider(rider_id: uuid.UUID, current: CurrentUser = Depends(require_admin),
                     db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    rider = _rider_or_404(db, rider_id)
    reactivate_user(db, rider.user_id, now, actor_id=current.user.id)
    return rider_profile_view(rider, db.get(User, rider.user_id))


# ------------------------------------------------------------------ admin accounts


class AdminIn(BaseModel):
    username: Username
    password: Password  # temporary: the new admin must replace it at the first sign-in


def _admin_view(u: User) -> dict:
    return {"id": str(u.id), "username": u.username, "account_active": u.active, "temporary_password": u.must_change_password}


def _admin_or_404(db: DBSession, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None or user.role != "admin":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Admin not found")
    return user


@router.get("/admins")
def list_admins(db: DBSession = Depends(get_db, scope="function")) -> list[dict]:
    return [_admin_view(u) for u in db.scalars(select(User).where(User.role == "admin").order_by(User.username))]


@router.post("/admins", status_code=status.HTTP_201_CREATED)
def create_admin(body: AdminIn, current: CurrentUser = Depends(require_admin), db: DBSession = Depends(get_db, scope="function"),
                 now: datetime = Depends(get_now)) -> dict:
    user_id = create_user(db, body.username, "admin", body.password.get_secret_value(), now, actor_id=current.user.id, temporary=True)
    if user_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is taken")
    return _admin_view(db.get(User, user_id))


@router.put("/admins/{user_id}/password")
def reset_admin_password(user_id: uuid.UUID, body: PasswordIn, current: CurrentUser = Depends(require_admin),
                         db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    user = _admin_or_404(db, user_id)
    set_password(db, user_id, body.password.get_secret_value(), now, actor_id=current.user.id, temporary=True)
    return _admin_view(user)


@router.post("/admins/{user_id}/deactivate")
def deactivate_admin(user_id: uuid.UUID, current: CurrentUser = Depends(require_admin),
                     db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    _admin_or_404(db, user_id)
    try:
        deactivate_user(db, user_id, now, actor_id=current.user.id)
    except LastAdminError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This is the last active admin; add another admin first") from None
    return _admin_view(db.get(User, user_id))


# ------------------------------------------------------------------ per-round rider setup


class RoundRiderIn(BaseModel):
    version: StrictInt | None = None  # None adds the rider to the round; otherwise the config_version being edited
    participating: bool | None = None
    vehicle: Vehicle | None = None
    capacity: Capacity | None = None
    start: StartKind | None = None


def _round_or_404(db: DBSession, round_id: uuid.UUID) -> DeliveryRound:
    rnd = lock_round(db, round_id)
    if rnd is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")
    return rnd


def _refuse_if_not_allowed(rnd: DeliveryRound, rider: Rider, user: User) -> None:
    """Checked whenever a rider joins a round or is added back."""
    if not user.active:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This rider's account is deactivated")
    if rnd.place and rider.place != rnd.place:
        theirs = f"delivers from Place {rider.place} only" if rider.place else "has no place yet"
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{rider.display_name} {theirs}; this round is Place {rnd.place}")
    if not rider.online:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{rider.display_name} is Offline; they must go Online first")


def _round_rider_rows(db: DBSession, round_id: uuid.UUID, rider_id: uuid.UUID | None = None):
    q = (select(RoundRider, Rider, User, RiderEndpoint)
         .join(Rider, Rider.id == RoundRider.rider_id)
         .join(User, User.id == Rider.user_id)
         .outerjoin(RiderEndpoint, (RiderEndpoint.round_id == RoundRider.round_id)
                    & (RiderEndpoint.rider_id == RoundRider.rider_id))
         .where(RoundRider.round_id == round_id)
         .order_by(Rider.display_name, Rider.id))
    if rider_id is not None:
        q = q.where(RoundRider.rider_id == rider_id)
    return db.execute(q).all()


@router.get("/rounds/{round_id}/riders")
def list_round_riders(round_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function"),
                      settings: Settings = Depends(get_settings)) -> list[dict]:
    if db.get(DeliveryRound, round_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")
    depots = {d.kind: d for d in db.scalars(select(Depot)).all()}
    return [admin_round_rider_view(rr, r, u, e, depots, settings.service_area)
            for rr, r, u, e in _round_rider_rows(db, round_id)]


@router.put("/rounds/{round_id}/riders/{rider_id}")
def set_round_rider(round_id: uuid.UUID, rider_id: uuid.UUID, body: RoundRiderIn, request: Request, background: BackgroundTasks,
                    db: DBSession = Depends(get_db, scope="function"), settings: Settings = Depends(get_settings),
                    now: datetime = Depends(get_now)) -> dict:
    """Add a rider to a round (version omitted) or change their setup. Any accepted change to
    participation, vehicle, capacity or start invalidates that rider's confirmation.

    Joining, also again, is an offer: the rider's phone is told, and the rider accepts or rejects."""
    depots = lock_depots_shared(db)
    rnd = _round_or_404(db, round_id)
    rider = db.get(Rider, rider_id, with_for_update={"read": True})  # their place cannot change until this is saved
    if rider is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rider not found")
    user = db.get(User, rider.user_id)
    rr = lock_round_rider(db, round_id, rider_id)
    joins = body.participating is not False if rr is None else bool(body.participating) and not rr.participating
    if rr is None:
        if body.version is not None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "This rider is not part of the round yet")
        vehicle = body.vehicle or rider.vehicle
        missing = [f for f, v in (("vehicle", vehicle), ("capacity", body.capacity), ("start", body.start)) if v is None]
        if missing:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Choose {', '.join(missing)} for this rider")
        participating = True if body.participating is None else body.participating
        if participating:
            _refuse_if_not_allowed(rnd, rider, user)
        rr = RoundRider(round_id=round_id, rider_id=rider_id, participating=participating, vehicle=vehicle,
                        capacity=body.capacity, start_kind=body.start, offer="open", config_version=1, created_at=now, updated_at=now)
        db.add(rr)
        db.flush()
        bump_round_input(db, round_id)
    else:
        if body.version is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "This rider is already part of the round; reload and edit")
        if rr.config_version != body.version:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                "This rider's setup changed since you opened it; reload and try again")
        if joins:
            _refuse_if_not_allowed(rnd, rider, user)
            rr.offer, rr.picked_up_at = "open", None
        changes = {"participating": body.participating, "vehicle": body.vehicle, "capacity": body.capacity,
                   "start_kind": body.start}
        changed = False
        for field, value in changes.items():
            if value is not None and getattr(rr, field) != value:
                setattr(rr, field, value)
                changed = True
        if changed:
            bump_config(db, rr, now)
    db.flush()
    if joins:
        background.add_task(push.notify, request.app.state.session_factory, settings, rider_id, now)
    (row,) = _round_rider_rows(db, round_id, rider_id)
    return admin_round_rider_view(*row, depots, settings.service_area)
