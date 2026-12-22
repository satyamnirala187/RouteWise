"""Screenshot data for M5 (synthetic customers only) on an e2e database. Run after services/api/scripts/e2e_setup.py:
    services/api/.venv/bin/python seed_m5.py <state.json> empty|riders|failed <workbook dir>
empty: no round, Office and Warehouse set, two riders; writes three workbooks. riders: Asha and Rohan join the newest round, confirmed.
failed: the newest round's last planning run failed. Orders, plans and routes are NOT seeded: the page imports, plans (on the real local
Valhalla tiles) and issues them."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "services/api"))
import openpyxl  # noqa: E402
from sqlalchemy import create_engine, delete, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from routewise_api.models import DeliveryRound, Depot, ImportBatch, PlanningRun, Rider, RiderEndpoint, RoundRider, RoutePlan, User  # noqa: E402
from routewise_api.routing.domain import Location  # noqa: E402
from routewise_api.routing.matrix.valhalla_local import ValhallaLocalProvider  # noqa: E402
from routewise_api.security import hash_password  # noqa: E402

state, stage, out = json.load(open(sys.argv[1])), sys.argv[2], Path(sys.argv[3])
now = datetime.now(timezone.utc)
ROWS = [("Ananya Sharma", "Notebook set"), ("Rahul Verma", "Water bottle"), ("Priya Singh", "Desk lamp"),
        ("Kabir Malhotra", "Backpack"), ("Sana Khan", "Headphones"), ("Arjun Mehta", "Shoes")]
PINS = [(28.6906, 77.2056), (28.6877, 77.2138), (28.6895, 77.2113), (28.6931, 77.2091), (28.6859, 77.2087), (28.6924, 77.2160)]


def workbook(name, rows):
    wb = openpyxl.Workbook()
    wb.active.append(["Name", "Product", "Contact", "Location", "Delivery Instructions"])
    for r in rows:
        wb.active.append(r)
    (out / name).mkdir(parents=True, exist_ok=True)
    wb.save(out / name / "customers-today.xlsx")


def far_pin():
    """A real point of the area that Valhalla snaps 200-300 m away: the case the confirmation is for."""
    grid = [Location(f"{a},{b}", "", 28.675 + a / 1000, 77.195 + b / 1000) for a in range(26) for b in range(31)]
    snaps = ValhallaLocalProvider(ROOT / "spikes/valhalla/data/valhalla_tiles", max_locations=1000).snap_distances_m(grid, "motor_scooter")
    return next((p.lat, p.lng) for p in grid if 200 < (snaps[p.id] or 0) < 300)


with Session(create_engine(state["database_url"])) as db:
    admin = db.scalar(select(User).where(User.username == "admin_e2e"))
    rnd = db.scalar(select(DeliveryRound).order_by(DeliveryRound.created_at.desc()))
    if stage == "empty":
        db.execute(delete(RoutePlan)); db.execute(delete(PlanningRun)); db.execute(delete(ImportBatch)); db.execute(delete(DeliveryRound))
        for kind, label, (lat, lng) in (("office", "Office", (28.6883, 77.2148)), ("warehouse", "Warehouse", (28.6868, 77.2104))):
            if db.get(Depot, kind) is None:
                db.add(Depot(kind=kind, label=label, lat=lat, lng=lng, updated_by=admin.id))
        good = [[c, p, f"98{i}4500123", f"https://www.google.com/maps?q={la},{ln}", None] for i, ((c, p), (la, ln)) in enumerate(zip(ROWS, PINS), 1)]
        workbook("valid", good)
        workbook("partial", good + [["Neha Gupta", None, "9874500123", f"https://www.google.com/maps?q={PINS[0][0]},{PINS[0][1]}", None],
                                    ["Vikram Rao", "Umbrella", "9884500123", None, None]])
        la, ln = far_pin()
        workbook("far", [*good[:5], [*good[5][:3], f"https://www.google.com/maps?q={la:.6f},{ln:.6f}", None]])
    elif stage == "riders":
        for name, dest in (("Asha", "home"), ("Rohan", "office")):
            r = db.scalar(select(Rider).where(Rider.display_name == name))
            if r is None:
                u = User(username=f"{name.lower()}_m5", role="rider", password_hash=hash_password("not-used-" + name))
                db.add(u); db.flush()
                r = Rider(user_id=u.id, display_name=name, vehicle="scooter"); db.add(r); db.flush()
            db.add(RoundRider(round_id=rnd.id, rider_id=r.id, vehicle="scooter", capacity=3, start_kind="office", confirmed_version=1, confirmed_at=now))
            db.flush()
            db.add(RiderEndpoint(round_id=rnd.id, rider_id=r.id, kind=dest, lat=28.6902 if dest == "home" else None, lng=77.2127 if dest == "home" else None,
                                 location_source="manual_pin" if dest == "home" else None))
    elif stage == "failed":
        db.add(PlanningRun(round_id=rnd.id, state="failed", requested_by=admin.id, requested_at=now, started_at=now, finished_at=now, input_version=rnd.input_version,
                           input_fingerprint="0" * 64, mode="smart", scope="round", error_code="ROUTING_ENGINE_UNAVAILABLE",
                           error_message="The local road-routing engine failed. No plan was saved; the previous plan is unchanged.", error_details=[]))
    db.commit()
