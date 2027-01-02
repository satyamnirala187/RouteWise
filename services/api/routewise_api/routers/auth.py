"""Sign-in, sign-out, current session, and replacing a temporary password. No self-registration (not in approved scope)."""

from __future__ import annotations

import threading
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session as DBSession

from .. import push
from ..accounts import set_password
from ..config import Settings
from ..deps import CurrentUser, check_origin, get_db, get_now, get_settings, require_user
from ..models import LoginFailure, Session, User
from ..security import Password, new_token, token_digest, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

THROTTLE_WINDOW = timedelta(minutes=15)
MAX_FAILURES_PER_USERNAME = 5
MAX_FAILURES_PER_IP = 20
# One password check at a time: guesses sent in parallel cannot all pass the limit before the first failure is counted, and
# cannot take 64 MiB each. shortcut: per process, move to a database lock if there is ever more than one API process.
_checking = threading.Lock()


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


def _session_view(current: CurrentUser, settings: Settings) -> dict:
    return {
        "username": current.user.username,
        "role": current.user.role,
        "rider_name": current.rider.display_name if current.rider else None,
        "csrf_token": current.session.csrf_token,
        "must_change_password": current.user.must_change_password,
        # A rider's own switch, and the key their browser needs to ask for notifications.
        "online": current.rider.online if current.rider else None,
        "push_key": push.public_key(settings) if current.rider else None,
    }


def _start_session(db: DBSession, response: Response, settings: Settings, user: User, now: datetime) -> None:
    token = new_token()
    db.add(Session(token_hash=token_digest(settings.secret_key, token), user_id=user.id,
                   csrf_token=new_token(), created_at=now, last_seen_at=now))
    response.set_cookie(
        settings.cookie_name,
        token,
        max_age=int(settings.session_absolute.total_seconds()),
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post("/login")
def login(
    body: LoginIn,
    request: Request,
    response: Response,
    db: DBSession = Depends(get_db, scope="function"),
    settings: Settings = Depends(get_settings),
    now: datetime = Depends(get_now),
) -> dict:
    check_origin(request, settings)  # login CSRF: only our own pages may post credentials
    if request.headers.get("content-type", "").split(";")[0].strip() != "application/json":
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "JSON required")
    key = body.username.strip().lower()[:64]   # lower-casing can make it longer than the column
    ip = request.client.host if request.client else "unknown"
    with _checking:   # taken before the first query, so a waiting request holds no database connection
        user = _checked_user(db, key, ip, body.password, now)
    db.execute(delete(LoginFailure).where(LoginFailure.username_key == key))
    _start_session(db, response, settings, user, now)
    return {"ok": True, "role": user.role}


def _checked_user(db: DBSession, key: str, ip: str, password: str, now: datetime) -> User:
    """The user whose password this is; otherwise 401 (the failure is counted) or 429."""
    since = now - THROTTLE_WINDOW
    db.execute(delete(LoginFailure).where(LoginFailure.at < since))
    by_user = db.scalar(select(func.count()).where(LoginFailure.username_key == key, LoginFailure.at >= since))
    by_ip = db.scalar(select(func.count()).where(LoginFailure.ip == ip, LoginFailure.at >= since))
    if by_user >= MAX_FAILURES_PER_USERNAME or by_ip >= MAX_FAILURES_PER_IP:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed sign-in attempts; try again later")

    # Locked until the session is saved, so a password reset at the same moment also ends this session.
    user = db.scalar(select(User).where(User.username == key).with_for_update(read=True))
    ok, rehash = verify_password(user.password_hash if user else None, password)
    if not ok or user is None or not user.active:
        db.add(LoginFailure(username_key=key, ip=ip, at=now))
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong username or password")
    if rehash:
        user.password_hash = rehash
    return user


@router.get("/session")
def current_session(current: CurrentUser = Depends(require_user), settings: Settings = Depends(get_settings)) -> dict:
    return _session_view(current, settings)


class NewPasswordIn(BaseModel):
    password: Password


@router.post("/password")
def replace_temporary_password(body: NewPasswordIn, response: Response, current: CurrentUser = Depends(require_user),
                               db: DBSession = Depends(get_db, scope="function"), settings: Settings = Depends(get_settings),
                               now: datetime = Depends(get_now)) -> dict:
    """The one thing a temporary password opens. Ends every session of the account and starts a new one here."""
    user = db.get(User, current.user.id, with_for_update=True, populate_existing=True)
    db.refresh(current.session)
    if current.session.revoked_at is not None:  # reset or deactivated while this request waited for the lock
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired; sign in again")
    if not user.must_change_password:
        raise HTTPException(status.HTTP_409_CONFLICT, "This password is not temporary")
    password = body.password.get_secret_value()
    if verify_password(user.password_hash, password)[0]:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Choose a password other than the temporary one")
    set_password(db, user.id, password, now, actor_id=user.id)
    _start_session(db, response, settings, user, now)
    return {"ok": True}


@router.post("/logout")
def logout(
    response: Response,
    current: CurrentUser = Depends(require_user),  # requires CSRF token
    settings: Settings = Depends(get_settings),
    now: datetime = Depends(get_now),
) -> dict:
    current.session.revoked_at = now
    response.delete_cookie(settings.cookie_name, path="/", secure=settings.cookie_secure, httponly=True, samesite="lax")
    return {"ok": True}
