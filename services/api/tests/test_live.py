"""M3: admin-only Live. Counts, per-rider progress and attention reasons for one round; nothing private leaves the server."""

import json
import uuid
from datetime import timedelta

from sqlalchemy import select, update

from routewise_api.models import DeliveryRound, Order, PlanningRun, RoundRider, User

from .conftest import Browser, make_user
from .planning_world import PUBLIC_DU, orders_by_code, plan_now, world  # noqa: F401  (fixture)
from .test_planning import PRIVATE
from .test_rider_status import post_status
from .test_round_setup import choose


def live(w, rid=None):
    return w.admin.get(f"/api/admin/rounds/{rid or w.rid}/live")


def rider_sets(w, name, code, status):
    """The rider's own status change: delivery progress, which never makes a saved route stale."""
    o = orders_by_code(w)[code]
    assert post_status(w.browsers[name], o["id"], status, o["version"]).status_code == 200


def by_name(body):
    return {r["name"]: r for r in body["riders"]}


def test_only_admins_may_read_live_and_an_unknown_round_is_404(world, app):
    anon, rider = Browser(app), world.browsers["Rider A"]
    for b, code in ((anon, 401), (rider, 403)):
        assert b.get(f"/api/admin/rounds/{world.rid}/live").status_code == code
    assert live(world).status_code == 200
    assert live(world, uuid.uuid4()).status_code == 404


def test_a_planned_round_has_counts_progress_and_no_attention(world, clock):
    w = world
    plan_now(w)
    body = live(w).json()
    assert body["generated_at"] == clock.now.isoformat()
    assert body["totals"] == {"orders": 11, "completed": 0, "pending": 11, "not_delivered": 0}
    assert sum(r["total"] for r in body["riders"]) == 11 and all(r["state"] == "delivering" and r["done"] == 0 for r in body["riders"])
    assert [r["name"] for r in body["riders"]] == ["Rider A", "Rider B", "Rider C"]
    assert body["attention"] == [] and body["round"]["label"].endswith(("Morning", "Afternoon", "Evening"))
    assert w.admin.get("/api/admin/rounds").json()[0]["label"] == body["round"]["label"]   # the round selector uses the same label


def test_delivery_progress_updates_the_counts_and_is_not_a_stale_route(world):
    w = world
    plan_now(w)
    rider_a = w.ids["Rider A"]
    held = [c for c, o in orders_by_code(w).items() if o["planning"]["assigned_rider_id"] == rider_a]
    for code in held:
        rider_sets(w, "Rider A", code, "Completed")
    body = live(w).json()
    a = by_name(body)["Rider A"]
    assert (a["done"], a["total"], a["state"]) == (len(held), len(held), "complete")
    assert body["totals"]["completed"] == len(held) and body["totals"]["pending"] == 11 - len(held)
    assert by_name(body)["Rider B"]["state"] == "delivering"
    assert body["attention"] == []                                    # progress alone never makes a saved route stale


def test_a_postponed_order_is_attention_for_its_rider_and_leaves_pending(world):
    w = world
    plan_now(w)
    rider_b = w.ids["Rider B"]
    code = next(c for c, o in orders_by_code(w).items() if o["planning"]["assigned_rider_id"] == rider_b)
    rider_sets(w, "Rider B", code, "Postponed")
    body = live(w).json()
    assert body["attention"] == [{"code": "postponed", "rider": "Rider B", "count": 1}]
    assert body["totals"]["pending"] == 10 and by_name(body)["Rider B"]["state"] == "delivering"


def test_a_changed_pin_makes_the_saved_route_stale(world):
    w = world
    plan_now(w)
    o = next(iter(orders_by_code(w).values()))
    p = PUBLIC_DU["hindu_college"]
    r = w.admin.send("POST", f"/api/admin/orders/{o['id']}/pin", json={"version": o["version"], "lat": p["lat"] + 0.001, "lng": p["lng"]})
    assert r.status_code == 200, r.text
    assert live(w).json()["attention"] == [{"code": "stale_route", "rider": None, "count": None}]


def test_a_riders_changed_end_point_is_outdated_until_they_confirm_again(world):
    w = world
    plan_now(w)
    assert choose(w.browsers["Rider C"], w.rid, "office", None).status_code == 200      # a new choice; the old confirmation no longer holds
    assert live(w).json()["attention"] == [{"code": "endpoint_outdated", "rider": "Rider C", "count": None}]


def test_the_latest_failed_run_is_attention_and_a_later_success_clears_it(world, db):
    w = world
    plan_now(w)
    owner = db.scalar(select(User.id).where(User.username == "admin1"))
    last = db.scalar(select(PlanningRun.requested_at).where(PlanningRun.round_id == uuid.UUID(w.rid)).order_by(PlanningRun.requested_at.desc()))

    def failed(state, at):
        db.add(PlanningRun(round_id=uuid.UUID(w.rid), state=state, requested_by=owner, requested_at=at, input_version=1,
                           input_fingerprint="0" * 64, mode="smart", scope="round"))
        db.commit()
    failed("failed", last - timedelta(hours=1))                                   # older than the successful run: not shown
    assert live(w).json()["attention"] == []
    failed("failed", last + timedelta(hours=1))
    assert live(w).json()["attention"] == [{"code": "run_failed", "rider": None, "count": None}]
    failed("interrupted", last + timedelta(hours=2))                              # an interrupted run is the same to the admin
    assert live(w).json()["attention"] == [{"code": "run_failed", "rider": None, "count": None}]


def test_a_round_with_no_plan_and_no_orders_is_empty_not_an_error(app, admin, db):
    owner = db.scalar(select(User.id).where(User.username == "admin1"))
    rnd = DeliveryRound(name="Empty", created_by=owner)
    db.add(rnd)
    db.commit()
    body = admin.get(f"/api/admin/rounds/{rnd.id}/live").json()
    assert body["totals"] == {"orders": 0, "completed": 0, "pending": 0, "not_delivered": 0} and body["riders"] == [] and body["attention"] == []


def test_nothing_private_leaves_the_server(world):
    w = world
    plan_now(w)
    code = next(c for c, o in orders_by_code(w).items() if o["planning"]["assigned_rider_id"] == w.ids["Rider A"])
    rider_sets(w, "Rider A", code, "Postponed")
    resp = live(w)
    body = resp.json()
    assert set(body) == {"generated_at", "round", "totals", "riders", "attention", "photos"}
    assert set(body["round"]) == {"id", "label"} and set(body["totals"]) == {"orders", "completed", "pending", "not_delivered"}
    assert all(set(r) == {"id", "name", "done", "total", "state", "picked_up"} for r in body["riders"])
    assert all(set(a) == {"code", "rider", "count"} for a in body["attention"])
    for secret in ["Test Customer", "0000000", "geo:0,0", "instructions", "contact", "lat", "lng", "location", "position", "destination",
                   "rider_a", "rider_b", "RW-P0", *PRIVATE]:
        assert str(secret) not in resp.text, secret
