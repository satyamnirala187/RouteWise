"""Owner, 2027-01-02: riders go Online, accept or reject a round, confirm the pickup, and prove every delivery with a photo.
Synthetic customers only; the push services are never contacted."""

import base64
import json
import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from sqlalchemy import select, update as sql_update

from routewise_api import push
from routewise_api.models import DeliveryPhoto, DeliveryRound, Order, Rider, Session
from routewise_api.retention import KEEP_PHOTOS, purge

from .conftest import PHOTO, Browser
from .planning_world import orders_by_code, plan_now, unissue
from .planning_world import world  # noqa: F401  (fixture)
from .test_rider_deliveries import deliveries
from .test_rider_status import item, mine, post_status, set_status, update
from .test_round_setup import accept, choose, confirm, put_rider, setup_of

JPEG = base64.b64decode(PHOTO["image"])
PHONE = "https://fcm.googleapis.com/fcm/send/synthetic-phone"


def availability(b, **body):
    return b.send("PUT", "/api/rider/availability", json=body)


def answer(w, name, yes):
    return accept(w.browsers[name], w.rid, yes)


def leave(w, name):
    """The admin takes the rider out, so that adding them back is a new offer."""
    assert put_rider(w.admin, w.rid, w.ids[name], version=setup_of(w.browsers[name], w.rid).json()["config_version"], participating=False).status_code == 200


def in_round(w, name):
    return next(r for r in w.admin.get(f"/api/admin/rounds/{w.rid}/riders").json() if r["display_name"] == name)


def offer_again(w, name):
    return put_rider(w.admin, w.rid, w.ids[name], version=in_round(w, name)["config_version"], participating=True)


def listed(w, name):
    return next((r for r in w.browsers[name].get("/api/rider/delivery-rounds").json() if r["round_id"] == w.rid), None)


@pytest.fixture
def sent(monkeypatch):
    """Every push that would leave the server; `sent.answer` is what the push service says (a status, or an error)."""
    class Sent(list):
        answer = 201

        def post(self, url, *, headers, timeout, **kw):
            assert not kw   # no body: nothing about a round, a rider or a customer leaves the server
            self.append((url, headers))
            if isinstance(self.answer, Exception):
                raise self.answer
            return httpx.Response(self.answer)
    s = Sent()
    monkeypatch.setattr(push.httpx, "post", s.post)
    return s


# ------------------------------------------------------------------ Online/Offline and the offer


def test_only_an_online_rider_is_offered_a_round_and_planning_waits_for_the_answer(world):  # noqa: F811
    w, b = world, world.browsers["Rider A"]
    leave(w, "Rider A")
    assert availability(b, online=False).json() == {"online": False}
    assert b.get("/api/auth/session").json()["online"] is False
    r = offer_again(w, "Rider A")
    assert r.status_code == 422 and "Offline" in r.json()["detail"] and in_round(w, "Rider A")["participating"] is False
    availability(b, online=True)
    assert offer_again(w, "Rider A").json()["offer"] == "open"
    assert listed(w, "Rider A")["offer"] == {"place": None, "start": "office", "vehicle": "scooter", "capacity": 5}
    blockers = w.admin.get(f"/api/admin/rounds/{w.rid}/readiness").json()["configuration_blockers"]
    assert [(x["code"], x["rider"]) for x in blockers] == [("offer_open", "Rider A")]

    assert answer(w, "Rider A", True).json() == {"offer": "accepted"} == answer(w, "Rider A", True).json()   # sent twice: the same
    assert listed(w, "Rider A")["offer"] is None and in_round(w, "Rider A")["offer"] == "accepted"
    assert answer(w, "Rider A", False).status_code == 409   # an accepted round is given back through the office only
    assert availability(b, online=False).status_code == 200 and listed(w, "Rider A")["participating"] is True   # Offline changes no round they are in


def test_a_rejected_round_leaves_the_phone_and_can_be_offered_again(world):  # noqa: F811
    w = world
    leave(w, "Rider A")
    assert answer(w, "Rider A", False).status_code == 404   # not theirs to answer any more
    offer_again(w, "Rider A")
    assert answer(w, "Rider A", False).json() == {"offer": "rejected"}
    row = in_round(w, "Rider A")
    assert (row["participating"], row["offer"]) == (False, "rejected") and listed(w, "Rider A") is None
    assert offer_again(w, "Rider A").json()["offer"] == "open"
    b = w.browsers["Rider A"]
    choose(b, w.rid, "office")
    assert confirm(b, w.rid).status_code == 200 and in_round(w, "Rider A")["offer"] == "accepted"   # who confirms the setup takes the round


# ------------------------------------------------------------------ push


def test_an_offer_wakes_the_riders_phone_with_an_empty_signed_message(world, settings, sent, clock):  # noqa: F811
    w, b = world, world.browsers["Rider A"]
    assert availability(b, push_endpoint=PHONE).json() == {"online": True}
    leave(w, "Rider A")
    assert sent == []
    assert offer_again(w, "Rider A").status_code == 200
    (url, headers), = sent
    assert url == PHONE
    token, key = (part.partition("=")[2] for part in headers["Authorization"].removeprefix("vapid ").split(", "))
    assert key == b.get("/api/auth/session").json()["push_key"] and w.admin.get("/api/auth/session").json()["push_key"] is None
    raw = lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))   # noqa: E731
    head, claims, signature = token.split(".")
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw(key))
    r, s = (int.from_bytes(raw(signature)[i:i + 32]) for i in (0, 32))
    public.verify(encode_dss_signature(r, s), f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))   # raises if the signature is wrong
    assert json.loads(raw(claims)) == {"aud": "https://fcm.googleapis.com", "exp": int((clock.now + timedelta(hours=12)).timestamp()), "sub": settings.allowed_origins[0]}


@pytest.mark.parametrize("problem", [500, httpx.ConnectTimeout("no answer")])
def test_a_push_that_fails_does_not_fail_the_offer_and_a_dead_phone_is_forgotten(world, sent, db, problem):  # noqa: F811
    w = world
    availability(w.browsers["Rider A"], push_endpoint=PHONE)
    stored = lambda: db.scalars(select(Session.push_endpoint).where(Session.push_endpoint.is_not(None))).all()   # noqa: E731
    for sent.answer in (problem, 410, 201):
        leave(w, "Rider A")
        assert offer_again(w, "Rider A").status_code == 200 and listed(w, "Rider A")["offer"]   # the page shows it all the same
        db.expire_all()
        assert stored() == ([PHONE] if sent.answer == problem else [])
    assert len(sent) == 2


def test_a_phone_notifies_only_who_is_signed_in_on_it(world, app, sent):  # noqa: F811
    w = world
    availability(w.browsers["Rider A"], push_endpoint=PHONE)
    availability(w.browsers["Rider B"], push_endpoint=PHONE)   # the same phone, now with Rider B
    for name in ("Rider A", "Rider B"):
        leave(w, name)
        offer_again(w, name)
    assert len(sent) == 1
    w.browsers["Rider B"].send("POST", "/api/auth/logout")
    w.browsers["Rider B"] = Browser(app)
    w.browsers["Rider B"].login("rider_b")
    leave(w, "Rider B")
    offer_again(w, "Rider B")
    assert len(sent) == 1


@pytest.mark.parametrize("address", ["https://example.com/x", "http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://fcm.googleapis.com.evil.example/x",
                                     "https://fcm.googleapis.com@evil.example/x", "https://fcm.googleapis.com:8443/x", "not an address"])
def test_the_server_never_posts_to_an_address_a_phone_made_up(world, address, db):  # noqa: F811
    assert availability(world.browsers["Rider A"], push_endpoint=address).status_code == 422
    assert db.scalars(select(Session.push_endpoint).where(Session.push_endpoint.is_not(None))).all() == []


# ------------------------------------------------------------------ pickup


@pytest.mark.parametrize("place, kind", [("A", "office"), ("B", "warehouse"), (None, "office")])
def test_pickup_is_confirmed_at_the_rounds_own_place_once_the_route_is_issued(world, db, clock, place, kind):  # noqa: F811
    w, b = world, world.browsers["Rider A"]
    db.execute(sql_update(DeliveryRound).values(place=place))
    db.commit()
    plan_now(w)
    pickup = lambda browser=b: browser.send("POST", f"/api/rider/rounds/{w.rid}/pickup")   # noqa: E731
    unissue(db, w)
    assert pickup().status_code == 409
    db.execute(sql_update(DeliveryRound).values(issued_at=clock.now))
    db.commit()
    shown = lambda: deliveries(b, w.rid).json()["setup"]["pickup"]   # noqa: E731
    assert (shown()["kind"], shown()["at"]) == (kind, None)
    first = clock.now
    assert pickup().status_code == 200
    clock.advance(minutes=5)
    assert pickup().status_code == 200 and datetime.fromisoformat(shown()["at"]) == first   # the first time counts
    picked = {r["name"]: r["picked_up"] for r in w.admin.get(f"/api/admin/rounds/{w.rid}/live").json()["riders"]}
    assert picked == {"Rider A": "14:30", "Rider B": None, "Rider C": None}   # IST


# ------------------------------------------------------------------ quantity and photo


def test_the_phone_shows_the_quantity(world, db):  # noqa: F811
    w = world
    plan_now(w)
    b, codes = mine(w, "Rider A")
    db.execute(sql_update(Order).where(Order.order_code == codes[0]).values(quantity=3))
    db.commit()
    shown = item(deliveries(b, w.rid).json(), codes[0])
    assert shown["quantity"] == 3 == b.get(f"/api/rider/orders/{shown['id']}").json()["quantity"]
    assert item(deliveries(b, w.rid).json(), codes[1])["quantity"] is None


def test_completed_needs_a_photo_which_only_the_office_sees_with_its_time_and_place(world, app, db):  # noqa: F811
    w = world
    plan_now(w)
    b, codes = mine(w, "Rider A")
    o = item(deliveries(b, w.rid).json(), codes[0])
    complete = lambda o, **photo: b.send("POST", f"/api/rider/orders/{o['id']}/status", json={"status": "Completed", "expected_version": o["version"], **photo})   # noqa: E731
    r = complete(o)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "photo_required"
    for bad in ({"image": base64.b64encode(b"<html>").decode()}, {"image": "%%%"}, {"image": base64.b64encode(JPEG + bytes(1024 * 1024)).decode()},
                {"taken_at": "2026-10-13T08:59:00"}, {"lat": 91}, {"lat": None}, {"accuracy_m": None}, {"accuracy_m": -1}):
        r = complete(o, photo=PHOTO | bad)
        assert r.status_code == 422, bad
        assert PHOTO["image"] not in r.text
    assert orders_by_code(w)[codes[0]]["status"] == "Pending" and db.scalars(select(DeliveryPhoto.order_id)).all() == []

    assert complete(o, photo=PHOTO).status_code == 200
    second = item(deliveries(b, w.rid).json(), codes[1])
    assert complete(second, photo=PHOTO | {"lat": None, "lng": None, "accuracy_m": None, "taken_at": "2099-01-01T00:00:00Z"}).status_code == 200   # no position, a wrong clock

    url = f"/api/admin/orders/{o['id']}/photo"
    r = w.admin.get(url)
    assert (r.content, r.headers["content-type"], r.headers["cache-control"], r.headers["x-content-type-options"]) == (JPEG, "image/jpeg", "no-store", "nosniff")
    assert b.get(url).status_code == 403 and Browser(app).get(url).status_code == 401
    assert w.admin.get(f"/api/admin/orders/{uuid.uuid4()}/photo").status_code == 404
    proof = {"time": "14:29", "lat": 28.6951, "lng": 77.2147, "accuracy_m": 12.5}   # IST
    unplaced = {"time": "14:30", "lat": None, "lng": None, "accuracy_m": None}      # never later than when it arrived
    assert w.admin.get(f"/api/admin/rounds/{w.rid}/live").json()["photos"] == [
        {"id": second["id"], "order_code": codes[1], "rider": "Rider A", "photo": unplaced}, {"id": o["id"], "order_code": codes[0], "rider": "Rider A", "photo": proof}]
    rows = {r["id"]: r["photo"] for r in w.admin.get(f"/api/admin/history/{w.rid}/deliveries").json()["rows"]}
    assert rows.pop(o["id"]) == proof and rows.pop(second["id"]) == unplaced and set(rows.values()) == {None}


def test_a_photo_taken_offline_is_kept_when_the_office_was_faster_and_never_replaces_another(world, db):  # noqa: F811
    w = world
    plan_now(w)
    b, codes = mine(w, "Rider A")
    o = item(deliveries(b, w.rid).json(), codes[0])
    set_status(w, codes[0], "Completed")   # the office, which needs no photo
    image = lambda: db.scalar(select(DeliveryPhoto.image).where(DeliveryPhoto.order_id == uuid.UUID(o["id"])))   # noqa: E731
    assert image() is None
    late = post_status(b, o["id"], "Completed", o["version"])
    assert late.status_code == 200 and late.json()["changed"] is False and image() == JPEG
    other = PHOTO | {"image": base64.b64encode(JPEG + b"another").decode()}
    again = lambda version: b.send("POST", f"/api/rider/orders/{o['id']}/status", json={"status": "Completed", "expected_version": version, "photo": other})   # noqa: E731
    assert again(1).status_code == 200 and image() == JPEG
    set_status(w, codes[0], "Pending")     # reopened by the office: the next delivery brings its own photo
    db.expire_all()
    assert again(orders_by_code(w)[codes[0]]["version"]).status_code == 200 and image() == JPEG + b"another"


def test_photos_are_deleted_after_15_days_even_in_an_unfinished_round(world, db, clock):  # noqa: F811
    w = world
    plan_now(w)
    _, codes = mine(w, "Rider A")
    update(w, "Rider A", codes[0], "Completed")
    arrived = clock.now
    left = lambda: len(db.scalars(select(DeliveryPhoto.order_id)).all())   # noqa: E731
    purge(db, arrived + KEEP_PHOTOS - timedelta(seconds=1))
    assert left() == 1
    purge(db, arrived + KEEP_PHOTOS)
    assert left() == 0 and orders_by_code(w)[codes[0]]["status"] == "Completed"
    assert all(r["photo"] is None for r in w.admin.get(f"/api/admin/history/{w.rid}/deliveries").json()["rows"])


def test_a_new_rider_starts_offline(admin, db):
    r = admin.send("POST", "/api/admin/riders", json={"username": "newcomer", "display_name": "New", "default_vehicle": "bike", "place": "A", "password": "a long enough password"})
    assert r.status_code == 201 and r.json()["online"] is False and db.scalar(select(Rider.online)) is False
