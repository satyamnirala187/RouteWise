"""Production UI M5: partial import and its fix queue, issuing routes, and the far-pin confirmation. Synthetic data only."""

import json

from sqlalchemy import func, select, update

from routewise_api.models import DeliveryRound, ImportBatch, Order

from .conftest import HEADER, PIN, upload, xlsx
from .planning_world import optimize, orders_by_code, plan_now, wait_run, world  # noqa: F401  (fixture)
from .test_concurrency import race, two_admins  # noqa: F401  (fixture)

GOOD = ["Test Customer Good", "Notebook", "09876500001", PIN, None]
NO_PRODUCT = ["Secret Customer One", None, "09876500002", PIN, "Secret note"]        # row 3
BAD_CONTACT = ["Secret Customer Two", "Secret Product", "call me maybe", PIN, None]  # row 4
MIXED = [HEADER, GOOD, NO_PRODUCT, BAD_CONTACT]
SECRETS = ["Secret", "09876500002", "call me", "28.68"]


def commit(admin, preview_id, **body):
    return admin.send("POST", f"/api/admin/imports/{preview_id}/commit", **({"json": body} if body else {}))


def partial_round(admin) -> str:
    r = commit(admin, upload(admin, xlsx(MIXED)).json()["id"], partial=True)
    assert r.status_code == 200, r.text
    return r.json()["round_id"]


# ------------------------------------------------------------------ partial import


def test_partial_import_is_an_explicit_choice_and_the_default_stays_all_or_nothing(admin, db):
    p = upload(admin, xlsx(MIXED)).json()
    for body in ({}, {"partial": False}):
        assert commit(admin, p["id"], **body).status_code == 422
    assert db.scalar(select(func.count()).select_from(Order)) == 0

    r = commit(admin, p["id"], partial=True)
    assert r.status_code == 200 and (r.json()["orders_created"], r.json()["skipped"]) == (1, 2)
    assert [o.customer_name for o in db.scalars(select(Order))] == ["Test Customer Good"]


def test_skipped_rows_keep_row_numbers_and_reasons_but_no_customer_values(admin, db):
    rid = partial_round(admin)
    skipped = admin.get(f"/api/admin/rounds/{rid}/skipped-rows").json()
    assert [s["row"] for s in skipped] == [3, 4]
    assert skipped[0]["reasons"] == ["Product is missing."] and "digits" in skipped[1]["reasons"][0]
    batch = db.scalar(select(ImportBatch))
    assert batch.rows is None
    stored = json.dumps([batch.summary, batch.filename])
    assert not [s for s in SECRETS if s in stored]


def test_partial_never_saves_an_empty_round_or_overrides_a_file_error(admin, db):
    none_valid = upload(admin, xlsx([HEADER, NO_PRODUCT])).json()
    no_column = upload(admin, xlsx([["Name", "Product", "Location"], ["Test Customer", "Box", PIN]])).json()
    for p in (none_valid, no_column):
        assert commit(admin, p["id"], partial=True).status_code == 422
    assert db.scalar(select(func.count()).select_from(DeliveryRound)) == 0


def test_two_simultaneous_partial_commits_save_one_round(app, db_url, two_admins, db):  # noqa: F811
    a, b = two_admins
    p = upload(a, xlsx(MIXED)).json()
    results = race(app, db_url, p["id"], [lambda: commit(a, p["id"], partial=True), lambda: commit(b, p["id"], partial=True)])
    assert sorted(r.status_code for r in results) == [200, 409]
    assert db.scalar(select(func.count()).select_from(DeliveryRound)) == 1
    assert db.scalar(select(func.count()).select_from(Order)) == 1


def test_a_shared_location_imports_ready_and_only_a_missing_or_broken_one_needs_a_pin(admin):
    p = upload(admin, xlsx([HEADER, GOOD, ["Test Customer NoPin", "Box", "09876500003", None, None],
                            ["Test Customer Broken", "Box", "09876500004", "near the gate", None]])).json()
    assert p["summary"]["can_commit"] and p["summary"]["needs_pin"] == 2
    rid = commit(admin, p["id"]).json()["round_id"]
    orders = {o["customer_name"]: o["location"] for o in admin.get(f"/api/admin/rounds/{rid}/orders").json()}
    assert orders["Test Customer Good"]["state"] == "resolved" and orders["Test Customer Good"]["in_service_area"]
    assert orders["Test Customer NoPin"]["note"] == "no location given"
    assert orders["Test Customer Broken"]["state"] == "needs_correction"


def test_a_skipped_row_is_completed_once_and_leaves_the_queue(admin, db):
    rid = partial_round(admin)
    url = f"/api/admin/rounds/{rid}/skipped-rows/3"
    body = {"customer_name": "Test Customer Fixed", "product": "Lamp", "contact": "09876500002", "location_link": PIN}
    before = db.scalar(select(DeliveryRound.input_version))
    assert admin.send("POST", url, json={**body, "contact": "call me"}).status_code == 422
    assert len(admin.get(f"/api/admin/rounds/{rid}/skipped-rows").json()) == 2   # a refused fix loses nothing
    r = admin.send("POST", url, json=body)
    assert r.status_code == 201 and r.json()["source_row"] == 3 and r.json()["location"]["state"] == "resolved"
    assert admin.send("POST", url, json=body).status_code == 404                  # a repeat adds nothing
    assert [s["row"] for s in admin.get(f"/api/admin/rounds/{rid}/skipped-rows").json()] == [4]
    db.rollback()
    assert db.scalar(select(func.count()).select_from(Order)) == 2
    assert db.scalar(select(DeliveryRound.input_version)) == before + 1           # a new order is planning input


# ------------------------------------------------------------------ issue routes


def unissue(db, w):
    db.execute(update(DeliveryRound).values(issued_at=None))
    db.commit()


def issue(w, version):
    return w.admin.send("POST", f"/api/admin/rounds/{w.rid}/issue", json={"plan_version": version})


def test_a_rider_sees_nothing_of_a_plan_until_it_is_issued_and_replans_stay_live(world, db):  # noqa: F811
    w = world
    unissue(db, w)
    plan = plan_now(w)
    assert plan["issued_at"] is None
    route = next(r for r in plan["routes"] if r["rider"] == "Rider A")
    order = route["stops"][0]["orders"][0]
    rider = w.browsers["Rider A"]
    deliveries = f"/api/rider/rounds/{w.rid}/deliveries"

    assert rider.get("/api/rider/orders").json() == []
    assert rider.get(f"/api/rider/orders/{order['id']}").status_code == 404
    listed = rider.get("/api/rider/delivery-rounds").json()[0]
    assert listed["has_plan"] is False and set(listed["orders"].values()) == {0}
    view = rider.get(deliveries).json()
    assert view["plan"] is None and view["reroute"]["available"] is False
    assert not (view["sequence"] or view["unsequenced"] or view["postponed"] or view["completed"])
    assert order["order_code"] not in json.dumps(view)
    r = rider.send("POST", f"/api/rider/orders/{order['id']}/status", json={"status": "Completed", "expected_version": 1})
    assert r.status_code == 404
    r = rider.send("POST", f"/api/rider/rounds/{w.rid}/reroute",
                   json={"origin": {"kind": "configured_start"}, "expected_plan_version": 1, "expected_revision": 0})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "NO_PLAN"
    assert rider.get(f"/api/rider/rounds/{w.rid}").status_code == 200   # their own setup stays available: planning needs it

    assert issue(w, 1).status_code == 200
    assert rider.get(deliveries).json()["plan"]["version"] == 1
    assert rider.get(f"/api/rider/orders/{order['id']}").status_code == 200
    issued_at = w.admin.get(f"/api/admin/rounds/{w.rid}/plan").json()["issued_at"]

    again = plan_now(w)
    assert (again["version"], again["issued_at"]) == (2, issued_at)
    assert rider.get(deliveries).json()["plan"]["version"] == 2


def test_only_the_reviewed_current_plan_can_be_issued_and_a_repeat_changes_nothing(world, db, clock):  # noqa: F811
    w = world
    unissue(db, w)
    assert issue(w, 1).json()["detail"]["code"] == "NO_PLAN"
    plan_now(w)
    assert issue(w, 7).json()["detail"]["code"] == "PLAN_CHANGED"
    o = next(iter(orders_by_code(w).values()))
    w.admin.send("PUT", f"/api/admin/orders/{o['id']}/priority", json={"version": o["version"], "first_priority": True})
    assert issue(w, 1).json()["detail"]["code"] == "PLAN_OUT_OF_DATE"
    plan_now(w)
    issued_at = lambda: w.admin.get(f"/api/admin/rounds/{w.rid}/plan").json()["issued_at"]  # noqa: E731
    assert issue(w, 2).status_code == 200
    first = issued_at()
    clock.advance(minutes=5)
    assert issue(w, 2).status_code == 200 and issued_at() == first is not None
    assert w.browsers["Rider A"].send("POST", f"/api/admin/rounds/{w.rid}/issue", json={"plan_version": 2}).status_code == 403


# ------------------------------------------------------------------ pins far from a road


def test_a_pin_over_200_m_from_a_road_needs_the_admins_confirmation(world):  # noqa: F811
    w = world
    orders = orders_by_code(w)
    at = lambda code: (orders[code]["location"]["lat"], orders[code]["location"]["lng"])  # noqa: E731
    w.provider.snaps = {at("RW-P001"): 200.0, at("RW-P002"): 240.2}
    r = optimize(w)
    detail = r.json()["detail"]
    assert r.status_code == 409 and detail["code"] == "PINS_FAR_FROM_ROAD"
    far = orders["RW-P002"]
    assert detail["far_pins"] == [{"id": far["id"], "version": far["version"], "order_code": "RW-P002", "distance_m": 241}]
    assert w.admin.get(f"/api/admin/rounds/{w.rid}/planning-runs").json() == []

    def confirmed(version):
        return w.admin.send("POST", f"/api/admin/rounds/{w.rid}/optimize",
                            json={"confirmed_far_pins": [{"id": far["id"], "version": version}]})

    assert confirmed(far["version"] + 1).status_code == 409   # confirmed for another state of the order
    ok = confirmed(far["version"])
    assert ok.status_code == 202 and wait_run(w, ok.json()["id"])["state"] == "succeeded"
