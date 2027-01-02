"""Account changes: create, set password, deactivate, reactivate. The admin API and the CLI both call these;
the rules live only here. Each change writes its `account_events` row in the same transaction.

Deactivation. A rider's account state is planning input (an inactive rider cannot be planned),
so deactivating a rider advances `input_version` of every round they currently participate in.
That one bump marks those rounds' saved plans out of date and makes any in-flight run end
`stale` at commit. Sessions are revoked as before. Ownership (assignments) and Completed
history are not touched; the round simply needs re-planning (readiness reports the inactive
account). A password or display-name change is not planning input and invalidates nothing.
Reactivating changes no plan either: rounds marked out of date stay so until they are planned again.
The last active admin cannot be deactivated: nobody could sign in to manage the rounds.

Temporary passwords. An admin who creates or resets another admin's account knows its password, so that password opens
nothing but the page to replace it (`must_change_password`, checked in `deps.require_admin`).

Locking order, the same as plan commits and optimize requests:
    depots (FOR SHARE) → affected rounds (FOR UPDATE, sorted by id) → for an admin, every active
    admin (FOR UPDATE, sorted by id) → the user row (FOR UPDATE)
Plan commits and optimize requests read account state while holding the round lock and the
user row FOR SHARE (see `planning.capture`), so a deactivation and a plan commit serialise:
either the commit finishes first and the deactivation's bump then marks the new plan out of
date, or the deactivation commits first and the commit sees the inactive account and the new
`input_version` and ends `stale`.

A rider could be added to another round between reading the affected rounds and locking the
user row. The set is therefore read again once the user row is held; if it grew, everything is
rolled back and the deactivation retries with the larger set. Any round joined after that
point cannot get a valid plan: its commit waits for the user row and then sees the inactive
account.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session as DBSession

from .models import AccountEvent, LoginFailure, Rider, RoundRider, Session, User
from .riders import bump_round_input, lock_depots_shared, lock_round
from .security import hash_password

MAX_ATTEMPTS = 5


class LastAdminError(Exception):
    """The account is the only active admin."""


@dataclass(frozen=True)
class Deactivated:
    changed: bool                         # False when the account was already inactive
    rounds_invalidated: tuple[uuid.UUID, ...]
    sessions_revoked: int


def revoke_sessions(db: DBSession, user_id: uuid.UUID, now: datetime) -> int:
    return db.execute(update(Session).where(Session.user_id == user_id, Session.revoked_at.is_(None))
                      .values(revoked_at=now)).rowcount


def clear_sign_in_lock(db: DBSession, username: str) -> None:
    """A rider locked out by wrong passwords can sign in now. Skips locked rows: sign-in locks these before the user row."""
    db.execute(delete(LoginFailure).where(LoginFailure.id.in_(
        select(LoginFailure.id).where(LoginFailure.username_key == username).with_for_update(skip_locked=True))))


def create_user(db: DBSession, username: str, role: str, password: str, now: datetime, *, actor_id: uuid.UUID | None,
                name: str | None = None, vehicle: str | None = None, place: str | None = None,
                temporary: bool = False) -> uuid.UUID | None:
    """The new user id, or None if the username is taken. The caller commits."""
    user_id = db.scalar(pg_insert(User).values(username=username, role=role, password_hash=hash_password(password),
                                            must_change_password=temporary)
                        .on_conflict_do_nothing(index_elements=["username"]).returning(User.id))
    if user_id is None:
        return None
    db.add(AccountEvent(at=now, actor_id=actor_id, action="create", user_id=user_id))
    if role == "rider":
        db.add(Rider(user_id=user_id, display_name=name or username, vehicle=vehicle, place=place))
    return user_id


def set_password(db: DBSession, user_id: uuid.UUID, password: str, now: datetime, *, actor_id: uuid.UUID | None,
                 temporary: bool = False) -> None:
    """Replaces the password and ends every session of the account. The caller commits."""
    password_hash = hash_password(password)  # slow on purpose, so before the lock
    # Sign-in holds this row FOR SHARE: a sign-in with the old password is either revoked below or sees the new hash.
    user = db.get(User, user_id, with_for_update=True, populate_existing=True)
    user.password_hash, user.must_change_password = password_hash, temporary
    revoke_sessions(db, user_id, now)
    clear_sign_in_lock(db, user.username)
    db.add(AccountEvent(at=now, actor_id=actor_id, action="set_password", user_id=user_id))


def reactivate_user(db: DBSession, user_id: uuid.UUID, now: datetime, *, actor_id: uuid.UUID | None) -> None:
    """The account can sign in again with its username and password. The caller commits."""
    user = db.get(User, user_id, with_for_update=True, populate_existing=True)
    if user.active:
        return
    user.active = True
    revoke_sessions(db, user_id, now)  # deactivation ended them; this makes sure none ever comes back to life
    clear_sign_in_lock(db, user.username)
    db.add(AccountEvent(at=now, actor_id=actor_id, action="reactivate", user_id=user_id))


def participating_rounds(db: DBSession, user_id: uuid.UUID) -> set[uuid.UUID]:
    return set(db.scalars(select(RoundRider.round_id).join(Rider, Rider.id == RoundRider.rider_id)
                          .where(Rider.user_id == user_id, RoundRider.participating.is_(True))).all())


def deactivate_user(db: DBSession, user_id: uuid.UUID, now: datetime, *, actor_id: uuid.UUID | None) -> Deactivated:
    """Deactivate an account and invalidate the planning input it affects. Commits `db`
    (it may roll back and retry internally, so the caller must not hold other work in it)."""
    rounds = participating_rounds(db, user_id)
    is_admin = db.scalar(select(User.role).where(User.id == user_id)) == "admin"  # a role never changes
    db.rollback()
    for _ in range(MAX_ATTEMPTS):
        lock_depots_shared(db)
        for round_id in sorted(rounds):
            lock_round(db, round_id)
        if is_admin:  # two admins deactivated at the same time: the second waits here and sees the first is gone
            admins = db.scalars(select(User.id).where(User.role == "admin", User.active).order_by(User.id).with_for_update()).all()
            if admins == [user_id]:
                db.rollback()
                raise LastAdminError
        user = db.get(User, user_id, with_for_update=True, populate_existing=True)
        if user is None:
            db.rollback()
            raise LookupError("no such user")
        now_rounds = participating_rounds(db, user_id)
        if not now_rounds <= rounds:
            rounds |= now_rounds
            db.rollback()  # a round was joined meanwhile; take its lock in order and retry
            continue
        changed = user.active
        invalidated: tuple[uuid.UUID, ...] = ()
        if changed:
            user.active = False
            invalidated = tuple(sorted(now_rounds))
            for round_id in invalidated:
                bump_round_input(db, round_id)
            db.add(AccountEvent(at=now, actor_id=actor_id, action="deactivate", user_id=user_id))
        revoked = revoke_sessions(db, user_id, now)
        db.commit()
        return Deactivated(changed, invalidated, revoked)
    db.rollback()
    raise RuntimeError("the rider kept joining rounds during deactivation; try again")
