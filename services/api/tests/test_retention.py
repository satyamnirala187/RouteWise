"""Customer details are deleted 30 days after a round is finished; counts, riders, statuses and times stay."""

import threading
from datetime import timedelta

import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import Session

from routewise_api import cli
from routewise_api.models import DeliveryRound, ImportBatch, Order, Rider, RiderEndpoint, RoundRider
from routewise_api.retention import KEEP, purge

from .conftest import Browser
from .test_history import CONTACT, LINK, NOW, add_round, world  # noqa: F401  (fixture)

SECOND = timedelta(seconds=1)
SECRETS = ("Ananya", "Kabir", "Sharma-orders", "Secret product", CONTACT, LINK, "LEAK-NOTE", "28.69", "77.21", "28.7001", "LEAK-REASON")


def finished(db, w, at, orders=None, created=None):
    """A round of completed orders last touched at `at`, with its import record and a rider's Home location."""
    rnd = add_round(db, w.admin_id, created or at - timedelta(hours=4), orders or [
        ("Ananya Sharma", w.asha, "Completed", at - timedelta(hours=1)), ("Kabir Malhotra", w.rohan, "Completed", at)])
    rnd.name = "Import 01 Sep 2026 10:00 IST — Sharma-orders.xlsx"
    for o in db.scalars(select(Order).where(Order.round_id == rnd.id)):
        o.updated_at, o.product, o.building_id = at, "Secret product", "b" * 32
    db.add(ImportBatch(created_by=w.admin_id, created_at=rnd.created_at, expires_at=at, state="committed", filename="Sharma-orders.xlsx",
                       summary={"skipped": [{"row": 9, "reasons": ["x"]}], "mapping": {"name": "Ananya"}}, round_id=rnd.id))
    db.add(RoundRider(round_id=rnd.id, rider_id=w.asha, vehicle="bike", capacity=5, start_kind="office", confirmed_version=1, confirmed_at=at))
    db.flush()
    db.add(RiderEndpoint(round_id=rnd.id, rider_id=w.asha, kind="home", lat=28.7001, lng=77.2002, location_source="manual_pin"))
    db.commit()
    return rnd


def everything(db):
    """Every row of every table as text, so a forgotten copy anywhere fails the test."""
    return "\n".join(str(r[0]) for t in inspect(db.get_bind()).get_table_names() for r in db.execute(text(f'SELECT t::text FROM "{t}" t')))


def snapshot(db, rnd):
    db.expire_all()
    return [db.execute(text(f"SELECT t::text FROM {t} t WHERE {c} = :r ORDER BY 1"), {"r": rnd.id}).scalars().all()
            for t, c in (("delivery_rounds", "id"), ("orders", "round_id"), ("import_batches", "round_id"), ("rider_endpoints", "round_id"))]


def test_a_finished_round_loses_every_customer_detail_and_history_still_works(db, admin, world):  # noqa: F811
    at = NOW - KEEP
    rnd = finished(db, world, at, orders=[("Ananya Sharma", world.asha, "Completed", at - timedelta(hours=1)), ("Kabir Malhotra", world.rohan, "Not delivered", None)])
    db.scalar(select(Order).where(Order.customer_name == "Kabir Malhotra")).not_delivered_reason = "LEAK-REASON"
    db.commit()
    text_before = everything(db)
    assert all(s in text_before for s in SECRETS)          # the check below can fail
    lst = admin.get("/api/admin/history").json()
    rows = admin.get(f"/api/admin/history/{rnd.id}/deliveries").json()["rows"]
    codes = dict(db.execute(select(Order.id, Order.order_code)).all())

    assert purge(db, NOW) == ([(rnd.id, 2)], [])
    text_after = everything(db)
    assert [s for s in SECRETS if s in text_after] == []
    # History: the same counts, riders, statuses and times; the order code stands where the name was, and the reason is gone.
    assert lst[0]["completed"] == 1 and lst[0]["not_delivered"] == 1
    assert admin.get("/api/admin/history").json() == lst
    after = admin.get(f"/api/admin/history/{rnd.id}/deliveries").json()["rows"]
    assert after == [r | {"customer": next(c for i, c in codes.items() if str(i) == r["id"]), "reason": None} for r in rows]
    code = after[0]["customer"]
    assert [r["customer"] for r in admin.get(f"/api/admin/history/{rnd.id}/deliveries", params={"q": code}).json()["rows"]] == [code]
    assert admin.get("/api/admin/history", params={"q": "ananya"}).json() == []
    assert admin.get("/api/admin/history", params={"q": "asha"}).json() == lst
    for path in ("orders", "live", "readiness", "skipped-rows", "riders"):
        assert admin.get(f"/api/admin/rounds/{rnd.id}/{path}").status_code == 200, path
    db.expire_all()
    assert db.get(DeliveryRound, rnd.id).purged_at == NOW


@pytest.mark.parametrize("age, due", [(KEEP - SECOND, False), (KEEP, True), (KEEP + SECOND, True)])
def test_the_boundary_is_30_days_after_the_last_change(db, world, age, due):  # noqa: F811
    rnd = finished(db, world, NOW - age, created=NOW - timedelta(days=90))
    before = snapshot(db, rnd)
    assert purge(db, NOW) == ([(rnd.id, 2)] if due else [], [])
    assert (snapshot(db, rnd) != before) is due


def test_a_late_completion_counts_even_when_the_round_is_old(db, world):  # noqa: F811
    finished(db, world, NOW - timedelta(days=60), created=NOW - timedelta(days=90), orders=[
        ("Ananya Sharma", world.asha, "Completed", NOW - timedelta(days=60)), ("Kabir Malhotra", world.rohan, "Completed", NOW - KEEP + SECOND)])
    assert purge(db, NOW) == ([], [])


@pytest.mark.parametrize("status", ["Pending", "Postponed"])
def test_an_unfinished_round_is_never_touched_however_old_and_is_reported(db, world, status):  # noqa: F811
    at = NOW - timedelta(days=400)
    old = finished(db, world, at, orders=[("Ananya Sharma", world.asha, "Completed", at), ("Kabir Malhotra", world.rohan, status, None)])
    done = finished(db, world, at)
    before = snapshot(db, old)
    assert purge(db, NOW) == ([(done.id, 2)], [(old.id, old.created_at)])
    assert snapshot(db, old) == before


def test_a_repeated_purge_changes_nothing(db, world):  # noqa: F811
    rnd = finished(db, world, NOW - KEEP)
    assert purge(db, NOW)[0] == [(rnd.id, 2)]
    before = everything(db)
    assert purge(db, NOW + timedelta(days=1)) == ([], [])
    assert everything(db) == before


def test_a_stop_half_way_keeps_whole_rounds_and_the_next_run_finishes(db, world, monkeypatch):  # noqa: F811
    from routewise_api import retention
    a, b = finished(db, world, NOW - timedelta(days=50)), finished(db, world, NOW - timedelta(days=40))
    before, real = snapshot(db, b), retention._purge_round

    def fails_on_b(session, round_id, now):
        n = real(session, round_id, now)
        if round_id == b.id:
            raise RuntimeError("stopped")
        return n
    monkeypatch.setattr(retention, "_purge_round", fails_on_b)
    with pytest.raises(RuntimeError):
        purge(db, NOW)
    db.rollback()
    assert snapshot(db, b) == before and db.get(DeliveryRound, a.id).purged_at == NOW
    monkeypatch.undo()
    assert purge(db, NOW) == ([(b.id, 2)], [])


def test_an_order_reopened_while_the_purge_waits_saves_the_round(db, db_url, world):  # noqa: F811
    rnd = finished(db, world, NOW - KEEP)
    order_id = db.scalar(select(Order.id).where(Order.round_id == rnd.id))
    db.commit()
    eng, got = create_engine(db_url), []

    def run():
        with Session(eng) as other:
            got.append(purge(other, NOW))
    with Session(eng) as editor:
        editor.execute(text("UPDATE orders SET status = 'Pending', completed_at = NULL, completed_by = NULL WHERE id = :i"), {"i": order_id})
        t = threading.Thread(target=run)
        t.start()
        for _ in range(100):   # until the purge waits for this order
            if db.scalar(text("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()")):
                break
            db.rollback()
            t.join(0.05)
        assert t.is_alive()
        editor.commit()
    t.join(10)
    eng.dispose()
    assert got == [([], [(rnd.id, rnd.created_at)])]
    assert "Ananya Sharma" in everything(db)


def test_a_purged_round_takes_no_new_customer_data(app, db, admin, world):  # noqa: F811
    rnd = finished(db, world, NOW - KEEP)
    rider = Browser(app)
    rider.login("asha")
    mine = lambda: [r["round_id"] for r in rider.get("/api/rider/delivery-rounds").json()]   # noqa: E731
    assert mine() == [str(rnd.id)]
    purge(db, NOW)
    o = db.scalar(select(Order).where(Order.round_id == rnd.id))
    for method, path, body in (("PATCH", "", {"customer_name": "Back Again"}), ("PATCH", "", {"status": "Pending"}),
                               ("POST", "/pin", {"lat": 28.69, "lng": 77.21}), ("POST", "/location-link", {"link": "28.69,77.21"})):
        r = admin.send(method, f"/api/admin/orders/{o.id}{path}", json={"version": o.version} | body)
        assert r.status_code == 409 and "deleted after 30 days" in r.text, path
    row = {"customer_name": "Back Again", "product": "p", "contact": "00000000001", "quantity": 1}
    assert admin.send("POST", f"/api/admin/rounds/{rnd.id}/skipped-rows/9", json=row).status_code == 404
    assert mine() == []
    home = {"kind": "home", "lat": 28.69, "lng": 77.21}
    assert rider.send("PUT", f"/api/rider/rounds/{rnd.id}/destination", json=home).status_code == 404
    assert purge(db, NOW + timedelta(days=60)) == ([], [])
    assert "Back Again" not in everything(db)


def test_uploads_nobody_saved_lose_their_rows_on_expiry_and_their_file_name_after_30_days(db, world):  # noqa: F811
    def upload(created):
        b = ImportBatch(created_by=world.admin_id, created_at=created, expires_at=created + timedelta(hours=1), state="preview",
                        filename="Sharma.xlsx", summary={"mapping": {}}, rows=[{"values": {"name": "Ananya"}}])
        db.add(b)
        db.commit()
        return b
    old, expired, open_ = upload(NOW - KEEP), upload(NOW - timedelta(hours=2)), upload(NOW)
    purge(db, NOW)
    db.expire_all()
    assert [(b.state, b.rows is None, b.filename) for b in (old, expired, open_)] == [
        ("discarded", True, ""), ("discarded", True, "Sharma.xlsx"), ("preview", False, "Sharma.xlsx")]


def test_nobody_can_purge_early(app, db, world, settings, monkeypatch, capsys):  # noqa: F811
    monkeypatch.setattr("routewise_api.cli.load_settings", lambda: settings)
    assert [p for p in app.openapi()["paths"] if "purge" in p or "retention" in p] == []        # no endpoint
    for extra in (["--force"], ["--days", "1"], ["0"]):
        with pytest.raises(SystemExit):
            cli.main(["purge", *extra])
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)
    young, due = finished(db, world, now - KEEP + timedelta(minutes=5)), finished(db, world, now - KEEP - timedelta(minutes=5))
    held = finished(db, world, now - timedelta(days=99), orders=[("Kabir Malhotra", world.rohan, "Postponed", None)])
    before = snapshot(db, young)
    capsys.readouterr()
    assert cli.main(["purge"]) == 0
    out = capsys.readouterr().out
    assert snapshot(db, young) == before and str(young.id) not in out
    assert f"purged round {due.id}: customer details of 2 order(s) deleted" in out and f"KEPT round {held.id}" in out
    assert "1 round(s) purged, 1 old unfinished round(s) kept" in out
    assert [s for s in SECRETS if s in out] == []              # the log names no customer
