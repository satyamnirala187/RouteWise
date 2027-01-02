"""Web Push: wakes a rider's phone when a round is offered. The message is EMPTY and the phone's own service worker shows a fixed
text, so nothing about a round, a rider or a customer reaches the browser's push service. Free, no account: the service only wants
each message signed (VAPID, RFC 8292) with one key pair, which is derived from ROUTEWISE_SECRET_KEY, so there is nothing to set up.

A push is a convenience. The rider's page shows every offer by itself, so a push that cannot be sent never fails a request."""

from __future__ import annotations

import base64
import hmac
import json
import logging
import uuid
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import select, update

from .config import Settings
from .models import Rider, Session

log = logging.getLogger("routewise")
logging.getLogger("httpx").setLevel(logging.WARNING)   # it logs each address, and whoever knows a push address can send to it

# The push services of Chrome, Firefox and Safari. A phone names its own address, so nothing else is ever contacted.
# shortcut: Edge on a Windows PC uses other hosts and gets no push, add them when a rider works on one.
PUSH_HOSTS = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
TTL_S = 4 * 3600   # how long the push service keeps it for a phone that is switched off
P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _private_key(settings: Settings) -> ec.EllipticCurvePrivateKey:
    seed = int.from_bytes(hmac.digest(settings.secret_key.encode(), b"web-push-vapid", "sha256"))
    return ec.derive_private_key(seed % (P256_ORDER - 1) + 1, ec.SECP256R1())


def public_key(settings: Settings) -> str:
    return _b64(_private_key(settings).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))


def _headers(settings: Settings, endpoint: str, now: datetime) -> dict[str, str]:
    url = urlsplit(endpoint)
    claims = {"aud": f"{url.scheme}://{url.netloc}", "exp": int((now + timedelta(hours=12)).timestamp()), "sub": settings.allowed_origins[0]}
    signed = ".".join(_b64(json.dumps(part).encode()) for part in ({"typ": "JWT", "alg": "ES256"}, claims))
    r, s = decode_dss_signature(_private_key(settings).sign(signed.encode(), ec.ECDSA(hashes.SHA256())))
    token = f"{signed}.{_b64(r.to_bytes(32) + s.to_bytes(32))}"
    return {"Authorization": f"vapid t={token}, k={public_key(settings)}", "TTL": str(TTL_S), "Urgency": "high"}


def notify(session_factory, settings: Settings, rider_id: uuid.UUID, now: datetime) -> None:
    """Runs after the answer to the admin was sent. Every phone the rider is signed in on."""
    with session_factory() as db:
        endpoints = db.scalars(select(Session.push_endpoint).join(Rider, Rider.user_id == Session.user_id)
                               .where(Rider.id == rider_id, Session.revoked_at.is_(None), Session.push_endpoint.is_not(None))).all()
    for endpoint in endpoints:
        try:
            status = httpx.post(endpoint, headers=_headers(settings, endpoint, now), timeout=10).status_code
        except httpx.HTTPError as exc:
            log.warning("push not sent: %s", type(exc).__name__)
            continue
        if status in (404, 410):   # the phone no longer takes them
            with session_factory() as db:
                db.execute(update(Session).where(Session.push_endpoint == endpoint).values(push_endpoint=None))
                db.commit()
        elif status >= 300:
            log.warning("push refused: %s", status)
