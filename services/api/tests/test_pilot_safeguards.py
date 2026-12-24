"""Pilot safeguards (owner decision, 2026-12-24): an order can be closed as Not delivered with a reason and never counts as
Completed; after Issue a re-plan moves no order between riders; a new round starts in equal mode. Synthetic customers only."""

import pytest
from sqlalchemy import func, select

from routewise_api.models import DeliveryRound, Order

from .conftest import HEADER, PIN, upload, xlsx
from .planning_world import optimize, orders_by_code, plan_now, unissue, wait_run, world  # noqa: F401  (fixture)
from .test_live import by_name, live
from .test_planning import all_codes, lock, routes, set_mode, set_status
from .test_planning_concurrency import Pause
from .test_rider_deliveries import all_items, deliveries, seq_codes
from .test_rider_status import hand_over, item, mine, post_status, round_versions, update


def close(w, code, reason="Shop closed", **more):
    o = orders_by_code(w)[code]
    return w.admin.send("PATCH", f"/api/admin/orders/{o['id']}", json={
        "version": o["version"], "status": "Not delivered", "not_delivered_reason": reason, **more})


def owners(w):
    return {c: o["planning"]["assigned_rider_id"] for c, o in orders_by_code(w).items()}


# ------------------------------------------------------------------ Not delivered


def test_a_closed_order_is_not_completed_anywhere_and_ends_the_riders_round(world, db):  # noqa: F811
    w = world
    plan_now(w)
    b, codes = mine(w, "Rider A")
    for code in codes[1:]:
        update(w, "Rider A", code, "Completed")
    update(w, "Rider A", codes[0], "Postponed")
    route_version = round_versions(db, w.rid)[1]
    assert b.get("/api/rider/snapshot").json()["rounds"] != []

    r = close(w, codes[0], "  Shop closed  ")
    assert r.status_code == 200 and (r.json()["status"], r.json()["not_delivered_reason"]) == ("Not delivered", "Shop closed")

    body, done = live(w).json(), len(codes) - 1
    assert body["totals"] == {"orders": 11, "completed": done, "pending": 11 - len(codes), "not_delivered": 1}
    a = by_name(body)["Rider A"]
    assert (a["done"], a["total"], a["state"]) == (done, len(codes), "complete")
    assert body["attention"] == [] and round_versions(db, w.rid)[1] == route_version   # nobody else's route went out of date

    h = w.admin.get("/api/admin/history").json()[0]
    assert (h["orders"], h["completed"], h["not_delivered"]) == (11, done, 1)
    row = next(x for x in w.admin.get(f"/api/admin/history/{w.rid}/deliveries").json()["rows"] if x["status"] == "Not delivered")
    assert (row["rider"], row["reason"], row["time"]) == ("Rider A", "Shop closed", None)

    # The rider: no longer their work, and nothing left open, so the phone goes on to the next round.
    assert codes[0] not in {x["order_code"] for x in all_items(deliveries(b, w.rid).json())}
    assert b.get("/api/rider/delivery-rounds").json()[0]["orders"] == {"pending": 0, "postponed": 0, "completed": done}
    assert b.get("/api/rider/snapshot").json()["rounds"] == []


@pytest.mark.parametrize("reason", [None, "", "   ", "x" * 201])
def test_closing_needs_a_reason(world, reason):  # noqa: F811
    assert close(world, "RW-P001", reason).status_code == 422
    assert orders_by_code(world)["RW-P001"]["status"] == "Pending"


def test_reopening_forgets_the_reason_and_needs_a_new_plan(world):  # noqa: F811
    w = world
    plan_now(w)
    assert close(w, "RW-P001").status_code == 200
    set_status(w, "RW-P001", "Pending")
    o = orders_by_code(w)["RW-P001"]
    assert (o["status"], o["not_delivered_reason"]) == ("Pending", None)
    assert live(w).json()["attention"] == [{"code": "stale_route", "rider": None, "count": None}]


def test_a_rider_can_neither_close_an_order_nor_change_a_closed_one(world):  # noqa: F811
    w = world
    plan_now(w)
    b, codes = mine(w, "Rider A")
    shown = item(deliveries(b, w.rid).json(), codes[0])
    assert post_status(b, shown["id"], "Not delivered", shown["version"]).status_code == 422
    assert close(w, codes[0]).status_code == 200
    late = post_status(b, shown["id"], "Completed", shown["version"])   # tapped on the phone before it knew
    assert late.status_code == 409 and late.json()["detail"]["code"] == "order_changed"
    assert post_status(b, shown["id"], "Completed", shown["version"] + 1).status_code == 422
    assert orders_by_code(w)[codes[0]]["status"] == "Not delivered"


def test_planning_leaves_a_closed_order_out_even_without_a_valid_pin(world, db):  # noqa: F811
    w = world
    o = db.scalar(select(Order).where(Order.order_code == "RW-P001"))
    o.location_state, o.lat, o.lng, o.location_source = "needs_correction", None, None, None
    db.commit()
    assert optimize(w).json()["detail"]["code"] == "NOT_READY"
    assert close(w, "RW-P001").status_code == 200
    assert w.admin.get("/api/admin/rounds").json()[0]["needs_pin"] == 0
    assert sorted(all_codes(plan_now(w))) == sorted(set(w.codes) - {"RW-P001"})
    code = mine(w, "Rider A")[1][0]                 # one a rider already holds: not recorded as Completed either
    assert close(w, code).status_code == 200
    plan = plan_now(w)
    assert code not in all_codes(plan) and plan["summary"]["completed_held"] == 0


# ------------------------------------------------------------------ after Issue, no order changes rider


def test_a_replan_after_issue_keeps_every_order_with_its_rider(world, db):  # noqa: F811
    """The same change of mode moves orders before Issue (test_replanning_before_issue_moves_orders_and_reports_it)."""
    w = world
    unissue(db, w)
    set_mode(w, "smart")
    v1 = plan_now(w)
    assert w.admin.send("POST", f"/api/admin/rounds/{w.rid}/issue", json={"plan_version": v1["version"]}).status_code == 200
    before = owners(w)
    set_mode(w, "equal")
    v2 = plan_now(w)
    assert owners(w) == before and v2["summary"]["ownership_changes"] == []
    assert sorted(all_codes(v2)) == sorted(all_codes(v1))


def test_a_plan_being_computed_while_the_round_is_issued_is_dropped(world, db, app):  # noqa: F811
    w = world
    unissue(db, w)
    set_mode(w, "smart")
    plan_now(w)
    before = owners(w)
    assert lock(w, "RW-P001", None).status_code == 200
    pause = Pause(app.state.planning)
    run_id = optimize(w).json()["id"]
    pause.wait()
    db.execute(DeliveryRound.__table__.update().values(issued_at=func.now()))   # Issue, while the free plan is ready to be saved
    db.commit()
    pause.go.set()
    run = wait_run(w, run_id)
    assert run["state"] == "stale" and owners(w) == before


def test_after_issue_a_lock_to_another_rider_is_refused_while_the_owner_is_in_the_round(world):  # noqa: F811
    w = world
    plan_now(w)
    code = mine(w, "Rider A")[1][0]
    before = owners(w)
    assert lock(w, code, "Rider B").status_code == 200
    r = optimize(w)
    assert r.status_code == 422 and (r.json()["detail"]["code"], r.json()["detail"]["details"]) == ("ISSUED_ORDER_MOVED", [code])
    assert owners(w) == before
    assert lock(w, code, None).status_code == 200
    plan_now(w)
    assert owners(w) == before


def test_when_a_rider_leaves_only_their_open_orders_move_and_only_where_the_admin_says(world):  # noqa: F811
    w = world
    plan_now(w)
    codes = mine(w, "Rider A")[1]
    update(w, "Rider A", codes[0], "Completed")
    before = owners(w)
    moved = hand_over(w, "Rider A", "Rider B")
    assert moved == sorted(codes[1:])
    assert lock(w, moved[0], None).status_code == 200          # one order nobody was named for: never guessed
    r = optimize(w)
    assert r.status_code == 422 and (r.json()["detail"]["code"], r.json()["detail"]["details"]) == ("ISSUED_RIDER_LEFT", [moved[0]])
    assert lock(w, moved[0], "Rider B").status_code == 200
    plan = plan_now(w)
    assert owners(w) == before | dict.fromkeys(moved, w.ids["Rider B"])
    assert set(moved) <= set(seq_codes(deliveries(w.browsers["Rider B"], w.rid).json()))
    assert "Rider A" not in routes(plan)


# ------------------------------------------------------------------ equal by default


def test_a_new_round_starts_in_equal_mode(admin, db):
    preview = upload(admin, xlsx([HEADER, ["Test Customer", "Notebook", "09876500001", PIN, None]])).json()
    assert admin.send("POST", f"/api/admin/imports/{preview['id']}/commit").status_code == 200
    assert db.scalar(select(DeliveryRound.mode)) == "equal"
