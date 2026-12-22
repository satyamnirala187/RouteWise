"""Screenshot data for M2 (synthetic only): 17 rounds in the e2e database, so the 15-round limit is visible, with the reference
customers and times in the newest. Run after services/api/scripts/e2e_setup.py:
    services/api/.venv/bin/python seed_history.py <state.json>"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "services/api"))
from sqlalchemy import create_engine, select, update  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from routewise_api.models import Assignment, DeliveryRound, Order, Rider, User  # noqa: E402
from routewise_api.security import hash_password  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
state = json.load(open(sys.argv[1]))
now = datetime.now(IST)
REF = [("Ananya Sharma", "Asha", "18:12"), ("Rahul Verma", "Rohan", "18:24"), ("Priya Singh", "Asha", "18:31"),
       ("Kabir Malhotra", "Rohan", "18:40"), ("Sana Khan", "Asha", "18:52"), ("Arjun Mehta", "Rohan", "19:05")]
FIRST = ["Meera", "Dev", "Isha", "Nikhil", "Tara", "Vikram", "Zoya", "Aman", "Riya", "Karan"]
LAST = ["Nair", "Bose", "Kapoor", "Iyer", "Gill", "Rao", "Sethi", "Joshi", "Menon", "Das"]

with Session(create_engine(state["database_url"])) as db:
    admin = db.scalar(select(User).where(User.username == "admin_e2e"))
    riders = {}
    for name in ("Asha", "Rohan"):
        u = User(username=f"{name.lower()}_history", role="rider", password_hash=hash_password("not-used-" + name))
        db.add(u); db.flush()
        r = Rider(user_id=u.id, display_name=name, vehicle="scooter"); db.add(r); db.flush()
        riders[name] = r.id
    db.execute(update(DeliveryRound).values(created_at=now - timedelta(days=60)))   # the e2e seeded round falls outside the last 15

    n = 0
    def make_round(created: datetime, rows: list[tuple[str, str, str | None, str]]):
        global n
        rnd = DeliveryRound(name="Import (synthetic)", created_by=admin.id, created_at=created); db.add(rnd); db.flush()
        for i, (cust, rider, hhmm, status) in enumerate(rows, 1):
            n += 1
            done = None
            if status == "Completed" and hhmm:
                h, m = map(int, hhmm.split(":")); done = created.replace(hour=h, minute=m, second=0, microsecond=0)
            o = Order(order_code=f"HS{n:05d}", round_id=rnd.id, source_row=i, customer_name=cust, product="Synthetic parcel", contact="00000000000",
                      location_link="https://example.invalid/synthetic", location_state="resolved", lat=28.69, lng=77.21, status=status,
                      completed_at=done, completed_by=admin.id if done else None)
            db.add(o); db.flush(); db.add(Assignment(order_id=o.id, rider_id=riders[rider]))
    def at(days_ago: int, hour: int) -> datetime:
        return (now - timedelta(days=days_ago)).replace(hour=hour, minute=0, second=0, microsecond=0)
    def filler(count: int, done: int, start: int, morning: bool):
        out = []
        for k in range(count):
            m = k * 7 + 12
            out.append((f"{FIRST[(k + start) % 10]} {LAST[(k * 3 + start) % 10]}", "Asha" if k % 2 == 0 else "Rohan",
                        f"{(9 if morning else 17) + m // 60:02d}:{m % 60:02d}" if k < done else None, "Completed" if k < done else "Pending"))
        return out

    make_round(at(0, 17), [(c, r, t, "Completed") for c, r, t in REF])
    make_round(at(0, 9), filler(18, 18, 1, True))
    make_round(at(1, 17), filler(21, 19, 2, False))
    make_round(at(1, 9), filler(16, 16, 3, True))
    for k in range(13):
        d = 2 + k // 2
        make_round(at(d, 17 if k % 2 == 0 else 9), filler(12 + k, 12 + k, k, k % 2 == 1))
    db.commit()
    print("seeded 17 rounds;", n, "orders")
