"""Places A and B: a round has one, its riders deliver from that one only, and no request can mix them. Synthetic data only."""

import threading

import pytest
from sqlalchemy import create_engine, func, select

from routewise_api.models import DeliveryRound, Order, Rider

from .conftest import HEADER, PIN, Browser, make_user, upload, xlsx
from .test_concurrency import _wait_for_lock_waiters


def row(n: int, place="A", quantity=1, product="Box"):
    return [f"Test Customer {n}", product, f"0987650000{n}", PIN, None, quantity, place]


def import_round(admin, *rows, partial=False) -> str:
    p = upload(admin, xlsx([HEADER, *rows])).json()
    r = admin.send("POST", f"/api/admin/imports/{p['id']}/commit", json={"partial": partial})
    assert r.status_code == 200, r.text
    return r.json()["round_id"]


@pytest.fixture
def riders(app, db) -> dict[str, str]:
    """Rider X delivers only from A, Rider Z only from B, Rider N has no place yet."""
    for username, name, place in (("rider_x", "Rider X", "A"), ("rider_z", "Rider Z", "B"), ("rider_n", "Rider N", None)):
        user = make_user(app, username, "rider", rider_name=name, vehicle="scooter")
        db.scalar(select(Rider).where(Rider.user_id == user.id)).place = place
    db.commit()
    return {name: str(rider_id) for name, rider_id in db.execute(select(Rider.display_name, Rider.id))}


def join(admin, rid, rider_id, **over):
    return admin.send("PUT", f"/api/admin/rounds/{rid}/riders/{rider_id}", json={"capacity": 5, "start": "office", **over})


def test_an_import_keeps_quantity_and_place(admin):
    rid = import_round(admin, row(1, "Place A", 2), row(2, " a ", "12"), row(3, "A", 3.0))
    assert [o["quantity"] for o in admin.get(f"/api/admin/rounds/{rid}/orders").json()] == [2, 12, 3]
    assert admin.get("/api/admin/rounds").json()[0]["place"] == "A"


def test_a_file_that_mixes_places_saves_nothing(admin, db):
    for rows in ([row(1, "A"), row(2, "B")], [row(1, "A"), row(2, "B", product=None)]):  # also when the other place is in a row with an error
        p = upload(admin, xlsx([HEADER, *rows])).json()
        assert "mixes Place A and Place B" in p["summary"]["file_errors"][0] and not p["summary"]["can_commit"]
        for partial in (False, True):
            assert admin.send("POST", f"/api/admin/imports/{p['id']}/commit", json={"partial": partial}).status_code == 422
    assert db.scalar(select(func.count()).select_from(DeliveryRound)) == 0


@pytest.mark.parametrize(("quantity", "place", "message"), [
    (None, "A", "Quantity is missing."), (0, "A", "Quantity must be"), (1.5, "A", "Quantity must be"), ("two", "A", "Quantity must be"),
    (10000, "A", "Quantity must be"), (True, "A", "Quantity must be"), (1, None, "Place is missing."), (1, "C", "Place must be A or B."), (1, "AB", "Place must be A or B.")])
def test_a_row_without_a_usable_quantity_or_place_is_an_error(admin, quantity, place, message):
    p = upload(admin, xlsx([HEADER, row(1, place, quantity)])).json()
    assert [i["message"].startswith(message) for i in p["rows"][0]["issues"]] == [True] and not p["summary"]["can_commit"]


def test_a_rider_joins_only_rounds_of_their_own_place(admin, riders):
    a, b = import_round(admin, row(1, "A")), import_round(admin, row(1, "B"))
    for rid, name, status in ((a, "Rider X", 200), (a, "Rider Z", 422), (b, "Rider Z", 200), (b, "Rider X", 422), (a, "Rider N", 422), (b, "Rider N", 422)):
        assert join(admin, rid, riders[name]).status_code == status, (rid == a, name)
    assert join(admin, a, riders["Rider Z"]).json()["detail"] == "Rider Z delivers from Place B only; this round is Place A"
    assert "no place yet" in join(admin, a, riders["Rider N"]).json()["detail"]
    for rid, name in ((a, "Rider X"), (b, "Rider Z")):
        assert [r["display_name"] for r in admin.get(f"/api/admin/rounds/{rid}/riders").json()] == [name]


def test_a_rider_cannot_be_put_aside_and_then_added_back_to_the_wrong_place(admin, riders):
    rid = import_round(admin, row(1, "A"))
    assert join(admin, rid, riders["Rider Z"], participating=False).status_code == 200
    assert join(admin, rid, riders["Rider Z"], version=1, participating=True).status_code == 422


def test_a_round_from_before_places_takes_any_rider(admin, riders, db):
    rid = import_round(admin, row(1))
    db.execute(DeliveryRound.__table__.update().values(place=None))
    db.commit()
    assert [join(admin, rid, rider).status_code for rider in riders.values()] == [200, 200, 200]


def test_a_riders_place_changes_only_outside_unfinished_rounds(admin, riders, db):
    rid, url = import_round(admin, row(1, "A")), f"/api/admin/riders/{riders['Rider X']}"
    assert join(admin, rid, riders["Rider X"]).status_code == 200
    r = admin.send("PATCH", url, json={"version": 1, "place": "B"})
    assert r.status_code == 422 and "unfinished Place A round" in r.json()["detail"]
    assert admin.send("PATCH", url, json={"version": 1, "place": "A", "display_name": "Rider X1"}).status_code == 200  # nothing about the place changes
    db.execute(Order.__table__.update().values(status="Completed"))
    db.commit()
    r = admin.send("PATCH", url, json={"version": 2, "place": "B"})
    assert r.status_code == 200 and r.json()["place"] == "B"


def test_a_place_change_and_joining_a_round_at_the_same_moment_never_mix(app, admin, riders, db_url, monkeypatch):
    """The rider is joining a Place A round, not saved yet: the change to B waits and is then refused."""
    from routewise_api.routers import admin_riders

    rid, done = import_round(admin, row(1, "A")), {}
    make_user(app, "admin2", "admin")
    second = Browser(app)
    second.login("admin2")
    checked, go, real = threading.Event(), threading.Event(), admin_riders._refuse_if_not_allowed
    monkeypatch.setattr(admin_riders, "_refuse_if_not_allowed", lambda *a: (real(*a), checked.set(), go.wait(30)))
    joining = threading.Thread(target=lambda: done.update(join=join(admin, rid, riders["Rider X"]).status_code))
    change = threading.Thread(target=lambda: done.update(change=second.send("PATCH", f"/api/admin/riders/{riders['Rider X']}", json={"version": 1, "place": "B"}).status_code))
    engine = create_engine(db_url)
    joining.start()
    try:
        assert checked.wait(30)
        change.start()
        _wait_for_lock_waiters(engine, 1)
    finally:
        go.set()
        engine.dispose()
    joining.join(30), change.join(30)
    assert done == {"join": 200, "change": 422}


def test_a_skipped_row_cannot_bring_another_place_into_the_round(admin, db):
    rid = import_round(admin, row(1, "A"), row(2, "A", product=None), partial=True)
    url, body = f"/api/admin/rounds/{rid}/skipped-rows/3", {"customer_name": "Test Customer 2", "product": "Lamp", "contact": "0987650002", "quantity": 4}
    for place in ({"place": "B"}, {}):
        r = admin.send("POST", url, json={**body, **place})
        assert r.status_code == 422 and "Place A only" in r.json()["detail"]
    assert admin.send("POST", url, json={**body, "place": "A", "quantity": 0}).status_code == 422
    assert db.scalar(select(func.count()).select_from(Order)) == 1
    assert admin.send("POST", url, json={**body, "place": "A"}).json()["quantity"] == 4


def test_the_quantity_can_be_corrected_without_touching_the_plan(admin, db):
    rid = import_round(admin, row(1))
    (order,), before = admin.get(f"/api/admin/rounds/{rid}/orders").json(), db.scalar(select(DeliveryRound.input_version))
    url = f"/api/admin/orders/{order['id']}"
    for bad in (0, 10000):
        assert admin.send("PATCH", url, json={"version": 1, "quantity": bad}).status_code == 422
    assert admin.send("PATCH", url, json={"version": 1, "quantity": 7}).json()["quantity"] == 7
    db.rollback()
    assert db.scalar(select(DeliveryRound.input_version)) == before
