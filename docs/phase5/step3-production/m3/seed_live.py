"""Screenshot data for M3 (synthetic only), in stages on the e2e database. Run after services/api/scripts/e2e_setup.py:
    services/api/.venv/bin/python seed_live.py <state.json> single|complete|attention
single: only the reference round (Asha 3/3, Rohan 1/3). complete: Rohan finishes. attention: a newer round is added with a
postponed order, an outdated rider end point and a failed planning run (so the round selector appears; the reference round becomes Yesterday · Morning)."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "services/api"))
from sqlalchemy import create_engine, delete, select, update  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from routewise_api.models import Assignment, DeliveryRound, Order, PlanningRun, Rider, RoundRider, User  # noqa: E402
from routewise_api.security import hash_password  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
state = json.load(open(sys.argv[1]))
stage = sys.argv[2]
now = datetime.now(IST)
REF = [("Ananya Sharma", "Asha"), ("Rahul Verma", "Rohan"), ("Priya Singh", "Asha"), ("Kabir Malhotra", "Rohan"), ("Sana Khan", "Asha"), ("Arjun Mehta", "Rohan")]

with Session(create_engine(state["database_url"])) as db:
    admin = db.scalar(select(User).where(User.username == "admin_e2e"))

    def rider(name):
        r = db.scalar(select(Rider).where(Rider.display_name == name))
        if r is None:
            u = User(username=f"{name.lower()}_live", role="rider", password_hash=hash_password("not-used-" + name))
            db.add(u); db.flush()
            r = Rider(user_id=u.id, display_name=name, vehicle="scooter"); db.add(r); db.flush()
        return r

    def make_round(created, rows, n0):
        rnd = DeliveryRound(name="Import (synthetic)", created_by=admin.id, created_at=created); db.add(rnd); db.flush()
        for name in {r for _, r, _ in rows}:
            db.add(RoundRider(round_id=rnd.id, rider_id=rider(name).id, vehicle="scooter", capacity=5, start_kind="office",
                              confirmed_version=1, confirmed_at=created))
        for i, (cust, who, status) in enumerate(rows, 1):
            done = created.replace(hour=18, minute=10 + i, second=0, microsecond=0) if status == "Completed" else None
            o = Order(order_code=f"LV{n0 + i:05d}", round_id=rnd.id, source_row=i, customer_name=cust, product="Synthetic parcel", contact="00000000000",
                      location_link="https://example.invalid/synthetic", location_state="resolved", lat=28.69, lng=77.21, status=status,
                      completed_at=done, completed_by=admin.id if done else None)
            db.add(o); db.flush(); db.add(Assignment(order_id=o.id, rider_id=rider(who).id))
        return rnd

    evening = now.replace(hour=17, minute=0, second=0, microsecond=0)
    if stage == "single":
        db.execute(delete(Assignment)); db.execute(delete(Order)); db.execute(delete(DeliveryRound))   # only the reference round
        done = {"Ananya Sharma", "Rahul Verma", "Priya Singh", "Sana Khan"}
        make_round(evening, [(c, r, "Completed" if c in done else "Pending") for c, r in REF], 0)
    elif stage == "complete":
        db.execute(update(Order).values(status="Completed", completed_at=evening.replace(hour=19, minute=5), completed_by=admin.id))
    elif stage == "attention":
        db.execute(update(DeliveryRound).values(created_at=evening - timedelta(days=1, hours=8)))   # the reference round becomes "Yesterday · Morning"
        rnd = make_round(evening, [("Meera Nair", "Asha", "Completed"), ("Dev Bose", "Rohan", "Postponed"),
                                   ("Isha Kapoor", "Rohan", "Pending"), ("Nikhil Iyer", "Asha", "Pending")], 100)
        db.execute(update(RoundRider).where(RoundRider.round_id == rnd.id, RoundRider.rider_id == rider("Rohan").id).values(config_version=2))
        db.add(PlanningRun(round_id=rnd.id, state="failed", requested_by=admin.id, requested_at=now, input_version=1, input_fingerprint="0" * 64, mode="smart", scope="round"))
    db.commit()
    print(stage, "ok")
