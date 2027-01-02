"""M2: admin-only History. The last 15 rounds, newest first; search by customer, rider or date; no contact or location leaves the server."""

from datetime import datetime, timedelta, timezone
import json

import pytest

from routewise_api import history
from routewise_api.models import Assignment, DeliveryRound, Order, Rider

from .conftest import Browser, make_user

NOW = datetime(2026, 10, 13, 9, 0, tzinfo=timezone.utc)   # the test clock: 14:30 IST on 13 Oct 2026
IST = timezone(timedelta(hours=5, minutes=30))
CONTACT, LINK = "98765-LEAK-1", "https://maps.example.invalid/LEAK-LINK"


def add_round(db, admin_id, created_at, orders=()):
    """orders: (customer, rider_id | None, status, completed_at | None)"""
    rnd = DeliveryRound(name="Import x", created_by=admin_id, created_at=created_at)
    db.add(rnd)
    db.flush()
    for n, (name, rider_id, st, done) in enumerate(orders, 1):
        o = Order(order_code=f"HX{rnd.id.hex[:8]}{n}", round_id=rnd.id, source_row=n, customer_name=name, product="p", contact=CONTACT,
                  instructions="LEAK-NOTE", location_link=LINK, location_state="resolved", lat=28.69, lng=77.21, status=st,
                  completed_at=done, completed_by=admin_id if done else None)
        db.add(o)
        db.flush()
        if rider_id:
            db.add(Assignment(order_id=o.id, rider_id=rider_id))
    db.commit()
    return rnd


@pytest.fixture
def world(app, db, admin):
    from sqlalchemy import select
    from routewise_api.models import User
    admin_id = db.scalar(select(User.id).where(User.username == "admin1"))
    make_user(app, "asha", "rider", rider_name="Asha")
    make_user(app, "rohan", "rider", rider_name="Rohan")
    asha, rohan = (db.scalar(select(Rider.id).where(Rider.display_name == n)) for n in ("Asha", "Rohan"))
    return type("W", (), {"admin_id": admin_id, "asha": asha, "rohan": rohan})


def test_label_boundaries_are_ist_not_utc():
    at = lambda *a: datetime(*a, tzinfo=IST)   # noqa: E731
    assert history.round_label(at(2026, 10, 13, 11, 59), NOW)[0] == "Today · Morning"
    assert history.round_label(at(2026, 10, 13, 12, 0), NOW)[0] == "Today · Afternoon"
    assert history.round_label(at(2026, 10, 13, 15, 59), NOW)[0] == "Today · Afternoon"
    assert history.round_label(at(2026, 10, 13, 16, 0), NOW)[0] == "Today · Evening"
    assert history.round_label(datetime(2026, 10, 12, 19, 0, tzinfo=timezone.utc), NOW)[0] == "Today · Morning"   # 00:30 IST on the 13th
    assert history.round_label(at(2026, 10, 12, 20, 0), NOW)[0] == "Yesterday · Evening"
    assert history.round_label(at(2026, 10, 10, 9, 0), NOW)[0] == "10 Oct · Morning"
    assert history.round_label(at(2025, 10, 10, 9, 0), NOW)[0] == "10 Oct 2025 · Morning"


def test_only_admins_may_read_history(app, admin, world):
    anon, rider = Browser(app), Browser(app)
    make_user(app, "rider9", "rider")
    rider.login("rider9")
    rid = "00000000-0000-4000-8000-000000000000"
    for path in ("/api/admin/history", f"/api/admin/history/{rid}/deliveries"):
        assert anon.get(path).status_code == 401
        assert rider.get(path).status_code == 403
    assert admin.get("/api/admin/history").status_code == 200


def test_lists_the_last_15_rounds_newest_first_and_older_ones_are_not_history(app, db, admin, world):
    made = [add_round(db, world.admin_id, NOW - timedelta(days=i, hours=1), [("Cust", world.asha, "Pending", None)]) for i in range(17)]
    got = admin.get("/api/admin/history").json()
    assert [r["id"] for r in got] == [str(r.id) for r in made[:15]]          # made[0] is the newest
    assert admin.get(f"/api/admin/history/{made[14].id}/deliveries").status_code == 200
    assert admin.get(f"/api/admin/history/{made[15].id}/deliveries").status_code == 404
    assert db.query(DeliveryRound).count() == 17                              # nothing is deleted


def test_counts_labels_and_rows(app, db, admin, world):
    done = lambda h, m: datetime(2026, 10, 13, h, m, tzinfo=IST)   # noqa: E731
    r = add_round(db, world.admin_id, datetime(2026, 10, 13, 16, 30, tzinfo=IST) - timedelta(days=0), [
        ("Ananya Sharma", world.asha, "Completed", done(18, 12)), ("Kabir Malhotra", world.rohan, "Completed", done(18, 40)),
        ("Old Customer", world.rohan, "Completed", None),               # completed before the time was recorded
        ("Rahul Verma", None, "Postponed", None)])
    got = admin.get("/api/admin/history").json()
    assert got == [{"id": str(r.id), "label": "Today · Evening", "orders": 4, "completed": 3, "not_delivered": 0}]
    body = admin.get(f"/api/admin/history/{r.id}/deliveries").json()
    assert body["round"] == got[0] and body["truncated"] is False
    assert [(x["customer"], x["rider"], x["time"], x["status"]) for x in body["rows"]] == [
        ("Ananya Sharma", "Asha", "18:12", "Completed"), ("Kabir Malhotra", "Rohan", "18:40", "Completed"),   # by completion time
        ("Old Customer", "Rohan", None, "Completed"), ("Rahul Verma", None, None, "Postponed")]               # unknown time stays None


def test_nothing_about_contact_or_location_leaves_the_server(app, db, admin, world):
    r = add_round(db, world.admin_id, NOW, [("Ananya Sharma", world.asha, "Completed", NOW)])
    lst, det = admin.get("/api/admin/history"), admin.get(f"/api/admin/history/{r.id}/deliveries")
    assert set(lst.json()[0]) == {"id", "label", "orders", "completed", "not_delivered"}
    assert set(det.json()) == {"round", "truncated", "rows"} and set(det.json()["rows"][0]) == {"id", "time", "customer", "rider", "status", "reason", "photo"}
    for text in (lst.text, det.text):
        for secret in (CONTACT, LINK, "LEAK-NOTE", "28.69", "77.21", "contact", "lat", "lng", "location", "instructions"):
            assert secret not in text, secret


def test_search_by_customer_rider_and_date(app, db, admin, world):
    a = add_round(db, world.admin_id, NOW - timedelta(hours=1), [("Ananya Sharma", world.asha, "Completed", NOW), ("Kabir Malhotra", world.rohan, "Completed", NOW)])
    b = add_round(db, world.admin_id, NOW - timedelta(days=3), [("Priya Singh", world.rohan, "Completed", NOW)])   # 10 Oct

    def ids(q):
        return {r["id"] for r in admin.get("/api/admin/history", params={"q": q}).json()}

    def names(rnd, q):
        return [x["customer"] for x in admin.get(f"/api/admin/history/{rnd.id}/deliveries", params={"q": q}).json()["rows"]]

    assert ids("") == {str(a.id), str(b.id)}
    assert ids("ananya") == {str(a.id)} and names(a, "ananya") == ["Ananya Sharma"]          # case-insensitive customer match
    assert ids("rohan") == {str(a.id), str(b.id)} and names(a, "ROHAN") == ["Kabir Malhotra"]   # rider match keeps that rider's rows
    assert ids("10 oct") == {str(b.id)} and ids("2026-10-10") == {str(b.id)}                  # date match
    assert names(b, "10 Oct") == ["Priya Singh"]                                              # a round matched by date keeps all its rows
    assert ids("today") == {str(a.id)}                                                        # the label is searchable too
    assert ids("  ananya   sharma ") == {str(a.id)}                                            # whitespace is normalised
    assert ids("nobody") == set()


def test_search_text_is_escaped_bounded_and_parameterised(app, db, admin, world):
    r = add_round(db, world.admin_id, NOW, [("100%_Real", world.asha, "Pending", None), ("100ABReal", world.asha, "Pending", None), ("Back\\slash", world.asha, "Pending", None)])

    def names(q):
        return [x["customer"] for x in admin.get(f"/api/admin/history/{r.id}/deliveries", params={"q": q}).json()["rows"]]

    assert names("100%") == ["100%_Real"]            # % is a character, not a wildcard
    assert names("_R") == ["100%_Real"]              # _ is a character, not "any one character"
    assert names("k\\s") == ["Back\\slash"]
    assert names("%") == ["100%_Real"]
    assert admin.get("/api/admin/history", params={"q": "'; DROP TABLE orders; --"}).json() == []
    assert db.query(Order).count() == 3                                                     # the table is still there
    assert admin.get("/api/admin/history", params={"q": "x" * 101}).status_code == 422
    assert admin.get("/api/admin/history", params={"q": "x" * 100}).status_code == 200
    assert admin.get("/api/admin/history", params={"q": "a\x00b"}).status_code == 422


def test_deliveries_are_capped_and_say_so(app, db, admin, world, monkeypatch):
    monkeypatch.setattr("routewise_api.routers.admin_history.MAX_ROWS", 3)
    r = add_round(db, world.admin_id, NOW, [(f"C{i}", world.asha, "Pending", None) for i in range(5)])
    body = admin.get(f"/api/admin/history/{r.id}/deliveries").json()
    assert len(body["rows"]) == 3 and body["truncated"] is True and body["round"]["orders"] == 5
