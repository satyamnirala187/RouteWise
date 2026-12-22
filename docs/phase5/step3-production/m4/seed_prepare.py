"""Screenshot data for M4 (synthetic only), in stages on the e2e database. Run after services/api/scripts/e2e_setup.py:
    services/api/.venv/bin/python seed_prepare.py <state.json> ready|fix|plan|stale|many
ready: the six reference customers, two confirmed riders, no plan. fix: one order needs a pin. plan: all pins fixed and a current plan is saved
(distances and times are made up for the picture). stale: the plan is out of date. many: 114 more orders, some with very long names."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "services/api"))
from sqlalchemy import create_engine, delete, select, update  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from routewise_api.models import (Assignment, DeliveryRound, Depot, Order, PlanningRun, PlanOrder, PlanRoute, Rider, RiderEndpoint,  # noqa: E402
                                  RoundRider, RoutePlan, User)
from routewise_api.security import hash_password  # noqa: E402

state = json.load(open(sys.argv[1]))
stage = sys.argv[2]
now = datetime.now(timezone.utc)
ROWS = [("Ananya Sharma", "Notebook set", "Asha"), ("Rahul Verma", "Water bottle", "Asha"), ("Priya Singh", "Desk lamp", "Asha"),
        ("Kabir Malhotra", "Backpack", "Rohan"), ("Sana Khan", "Headphones", "Rohan"), ("Arjun Mehta", "Shoes", "Rohan")]
PINS = [(28.6906, 77.2056), (28.6877, 77.2138), (28.6895, 77.2113), (28.6931, 77.2091), (28.6859, 77.2087), (28.6924, 77.2160)]
LONG = "Aleksandrina Bartholomew-Featherstonehaugh de la Rosa Fernandez-Montgomery the Third of Greater Delhi Cantonment"

with Session(create_engine(state["database_url"])) as db:
    admin = db.scalar(select(User).where(User.username == "admin_e2e"))

    def rider(name):
        r = db.scalar(select(Rider).where(Rider.display_name == name))
        if r is None:
            u = User(username=f"{name.lower()}_prepare", role="rider", password_hash=hash_password("not-used-" + name))
            db.add(u); db.flush()
            r = Rider(user_id=u.id, display_name=name, vehicle="scooter"); db.add(r); db.flush()
        return r

    rnd = db.scalar(select(DeliveryRound).order_by(DeliveryRound.created_at.desc()))
    orders = lambda: list(db.scalars(select(Order).where(Order.round_id == rnd.id).order_by(Order.source_row)))  # noqa: E731

    if stage == "ready":
        db.execute(delete(Assignment)); db.execute(delete(Order)); db.execute(delete(DeliveryRound))
        for kind, label, (lat, lng) in (("office", "Office", (28.6883, 77.2148)), ("warehouse", "Warehouse", (28.6868, 77.2104))):
            if db.get(Depot, kind) is None:
                db.add(Depot(kind=kind, label=label, lat=lat, lng=lng, updated_by=admin.id))
        rnd = DeliveryRound(name="Import (synthetic)", created_by=admin.id); db.add(rnd); db.flush()
        for name, dest in (("Asha", "home"), ("Rohan", "office")):
            r = rider(name)
            db.add(RoundRider(round_id=rnd.id, rider_id=r.id, vehicle="scooter", capacity=5, start_kind="office", confirmed_version=1, confirmed_at=now))
            db.flush()
            db.add(RiderEndpoint(round_id=rnd.id, rider_id=r.id, kind=dest, lat=28.6902 if dest == "home" else None, lng=77.2127 if dest == "home" else None,
                                 location_source="manual_pin" if dest == "home" else None))
        for i, ((cust, product, _), (lat, lng)) in enumerate(zip(ROWS, PINS), 1):
            db.add(Order(order_code=f"PR{i:05d}", round_id=rnd.id, source_row=i, customer_name=cust, product=product, contact=f"98{i}4500123",
                         location_link="https://example.invalid/synthetic", location_state="resolved", lat=lat, lng=lng, location_source="manual_pin"))
    elif stage == "fix":
        o = next(o for o in orders() if o.customer_name == "Rahul Verma")
        o.location_state, o.lat, o.lng, o.location_source = "needs_correction", None, None, None
        o.location_note = "The link did not contain a place"
    elif stage in ("plan", "stale"):
        if stage == "plan":
            o = next(o for o in orders() if o.customer_name == "Rahul Verma")
            o.location_state, o.lat, o.lng, o.location_source, o.location_note = "resolved", PINS[1][0], PINS[1][1], "manual_pin", None
            run = PlanningRun(round_id=rnd.id, state="succeeded", requested_by=admin.id, requested_at=now, started_at=now, finished_at=now,
                              input_version=rnd.input_version, input_fingerprint="0" * 64, mode="smart", scope="round")
            db.add(run); db.flush()
            plan = RoutePlan(round_id=rnd.id, version=1, run_id=run.id, is_current=True, mode="smart", input_version=rnd.input_version,
                             input_fingerprint="0" * 64, route_version=rnd.route_version, distance_label="Synthetic picture data",
                             provenance={"provider": "synthetic", "real_road": False}, warnings=[], created_by=admin.id, created_at=now,
                             summary={"planned_orders": 6, "postponed_held": 0, "completed_held": 0, "total_road_distance_m": 9300,
                                      "total_road_duration_s": 4920, "ownership_changes": [], "rider_revisions_superseded": []})
            db.add(plan); db.flush()
            for name, dist, dur, end in (("Asha", 4200, 2280, "home"), ("Rohan", 5100, 2640, "office")):
                r = rider(name)
                db.add(PlanRoute(plan_id=plan.id, rider_id=r.id, vehicle="scooter", profile="motor_scooter", capacity=5, start_kind="office",
                                 endpoint_kind=end, open_route=False, road_distance_m=dist, road_duration_s=dur))
                db.flush()
                mine = [o for o, row in zip(orders(), ROWS) if row[2] == name]
                for seq, o in enumerate(mine, 1):
                    db.add(PlanOrder(plan_id=plan.id, order_id=o.id, rider_id=r.id, role="active", stop_seq=seq))
                    db.add(Assignment(order_id=o.id, rider_id=r.id))
        else:
            db.execute(update(DeliveryRound).where(DeliveryRound.id == rnd.id).values(route_version=DeliveryRound.route_version + 1))
    elif stage == "many":
        base = len(orders())
        for k in range(114):
            i = base + k + 1
            db.add(Order(order_code=f"PR{i:05d}", round_id=rnd.id, source_row=i, customer_name=LONG if k == 0 else f"Customer {i} " + "Kumar" * (k % 4),
                         product="Synthetic parcel " + "x" * (k % 3 * 20), contact=f"98{i % 10}4500123", location_link="https://example.invalid/synthetic",
                         location_state="resolved", lat=28.69 + (k % 10) / 2000, lng=77.21 + (k % 7) / 2000, location_source="manual_pin"))
    db.commit()
    print(stage, "ok")
