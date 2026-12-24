"""Step 1 audit seeding: isolated routewise_audit DB, 1 admin + 3 riders (synthetic), synthetic workbook.
Passwords are random, written only to creds.json (chmod 600) and never printed."""
import json, os, secrets, sys
from pathlib import Path

REPO = Path("/Users/satyamnirala/Projects/RouteWise")
OUT = Path(sys.argv[1])
sys.path.insert(0, str(REPO / "services/api"))
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from routewise_api.config import load_settings
from routewise_api.models import Rider, User
from routewise_api.security import hash_password
import openpyxl

load_settings()
url = os.environ["TEST_DATABASE_URL"].rsplit("/", 1)[0] + "/routewise_audit"
eng = create_engine(url)
with eng.begin() as c:
    c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
cfg = Config(str(REPO / "services/api/alembic.ini"))
cfg.set_main_option("script_location", str(REPO / "services/api/migrations"))
cfg.cmd_opts = type("o", (), {"x": [f"url={url}"]})()
command.upgrade(cfg, "head")

riders = {"audit_asha": ("Asha", "scooter"), "audit_bilal": ("Bilal", "bike"), "audit_chitra": ("Chitra", "scooter")}
creds = {n: secrets.token_urlsafe(14) for n in ("audit_admin", *riders)}
with Session(eng) as db:
    for n, pw in creds.items():
        u = User(username=n, role="admin" if n == "audit_admin" else "rider", password_hash=hash_password(pw))
        db.add(u); db.flush()
        if n in riders:
            db.add(Rider(user_id=u.id, display_name=riders[n][0], vehicle=riders[n][1]))
    db.commit()

fx = {p["id"]: p for p in json.loads((REPO / "tests/fixtures/public_locations_du_north.json").read_text())["locations"]}
OUT.mkdir(parents=True, exist_ok=True)
wb = openpyxl.Workbook(); ws = wb.active
ws.append(["Name", "Product", "Contact", "Location", "Delivery Instructions"])
good = ["kirori_mal", "hansraj", "hindu_college", "st_stephens", "miranda_house", "ramjas", "srcc", "daulat_ram", "kamla_nagar"]
for i, k in enumerate(good, 1):
    p = fx[k]
    ws.append([f"Audit Customer {i}", f"Synthetic parcel {i}", f"0000002{i:04d}",
               f"https://www.google.com/maps?q={p['lat']},{p['lng']}", "Synthetic note" if i == 1 else None])
# deliberately flawed synthetic rows (review/fix screens)
ws.append(["Audit Customer 10", "Synthetic parcel 10", "0000002 0010", None, None])                      # no location
ws.append(["Audit Customer 11", "Synthetic parcel 11", "9.87E+09", "https://www.google.com/maps?q=28.69,77.21", None])  # bad contact
ws.append(["Audit Customer 12", "Synthetic parcel 12", "0000002 0012", "https://www.google.com/maps?q=12.9716,77.5946", None])  # outside area
ws.append(["Audit Customer 13", "Synthetic parcel 13", "0000002 0013", "https://example.invalid/not-a-map", None])  # not a maps link
wb.save(OUT / "audit-orders.xlsx")
(OUT / "creds.json").write_text(json.dumps({"passwords": creds, "database": "routewise_audit",
    "points": {k: {"lat": fx[k]["lat"], "lng": fx[k]["lng"]} for k in ("office", "warehouse", "home_r1", "custom_r2")}}))
(OUT / "creds.json").chmod(0o600)
print("seeded", len(creds), "users,", len(good) + 4, "workbook rows")
