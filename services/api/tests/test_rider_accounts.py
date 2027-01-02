"""Rider accounts in the admin portal (M7): create, set password, deactivate, reactivate. Admin-only access and CSRF on these routes are
checked for every admin endpoint in test_permissions.py; deactivation against running plans in test_account_deactivation.py."""

import io
import logging
import threading

import pytest
from sqlalchemy import create_engine, select, text

from routewise_api import accounts, cli
from routewise_api.models import AccountEvent, DeliveryRound, Rider, User

from .conftest import Browser, make_user
from .planning_world import plan_now, world  # noqa: F401  (fixture)
from .test_concurrency import _wait_for_lock_waiters
from .test_permissions import all_api_routes

PW, NEW_PW = "first-Rider-secret-1", "second-Rider-secret-2"
BODY = {"username": " Dev.R ", "display_name": " Dev ", "default_vehicle": "bike", "place": "A", "password": PW}


def events(db) -> list[tuple]:
    db.expire_all()
    names = dict(db.execute(select(User.id, User.username)).all())
    return [(names.get(e.actor_id), e.action, names[e.user_id]) for e in db.scalars(select(AccountEvent).order_by(AccountEvent.id))]


def test_account_routes_are_under_the_checks_every_admin_route_gets(app):
    assert {("POST", "/api/admin/riders"), ("PUT", "/api/admin/riders/{rider_id}/password"),
            ("POST", "/api/admin/riders/{rider_id}/deactivate"), ("POST", "/api/admin/riders/{rider_id}/reactivate")} <= set(all_api_routes(app))


def test_a_refused_request_changes_nothing(app, admin, db):
    rider = admin.send("POST", "/api/admin/riders", json=BODY).json()["id"]
    before = events(db)
    rb = Browser(app)
    assert rb.login("dev.r", PW).status_code == 200
    for b, kw in ((admin, {"csrf": False}), (admin, {"origin": "https://evil.example"}), (rb, {})):
        assert b.send("POST", "/api/admin/riders", json={**BODY, "username": "other"}, **kw).status_code == 403
        assert b.send("PUT", f"/api/admin/riders/{rider}/password", json={"password": NEW_PW}, **kw).status_code == 403
        assert b.send("POST", f"/api/admin/riders/{rider}/deactivate", **kw).status_code == 403
        assert b.send("POST", f"/api/admin/riders/{rider}/reactivate", **kw).status_code == 403
    assert events(db) == before and rb.get("/api/auth/session").status_code == 200
    assert db.scalar(select(User).where(User.username == "other")) is None


def test_create_rider_who_can_then_sign_in(app, admin, db):
    r = admin.send("POST", "/api/admin/riders", json=BODY)
    assert r.status_code == 201
    created = r.json()
    assert {k: created[k] for k in ("username", "display_name", "default_vehicle", "account_active")} == {
        "username": "dev.r", "display_name": "Dev", "default_vehicle": "bike", "account_active": True}
    assert created in admin.get("/api/admin/riders").json()
    rb = Browser(app)
    assert rb.login("dev.r", PW).json()["role"] == "rider" and rb.get("/api/rider/rounds").status_code == 200
    assert events(db) == [("admin1", "create", "dev.r")]
    for name in ("DEV.R", "admin1"):  # taken by a rider, by an admin
        assert admin.send("POST", "/api/admin/riders", json={**BODY, "username": name}).status_code == 409
    assert len(events(db)) == 1 and len(db.scalars(select(Rider)).all()) == 1


@pytest.mark.parametrize("bad", [{"username": "ab"}, {"username": "has space"}, {"username": "x" * 65}, {"display_name": "  "},
                                 {"default_vehicle": "car"}, {"place": "C"}, {"password": "eleven-char"}, {"password": "x" * 257}])
def test_create_rider_refuses_invalid_fields(admin, db, bad):
    r = admin.send("POST", "/api/admin/riders", json={**BODY, **bad})
    assert r.status_code == 422 and bad.get("password", PW) not in r.text
    assert events(db) == []


def test_a_new_password_replaces_the_old_one_and_ends_the_riders_sessions(app, admin, db):
    rider = admin.send("POST", "/api/admin/riders", json=BODY).json()["id"]
    phone, tablet = Browser(app), Browser(app)
    assert phone.login("dev.r", PW).status_code == tablet.login("dev.r", PW).status_code == 200
    for _ in range(5):
        Browser(app).login("dev.r", "wrong password!!")
    assert Browser(app).login("dev.r", PW).status_code == 429
    assert admin.send("PUT", f"/api/admin/riders/{rider}/password", json={"password": "eleven-char"}).status_code == 422
    assert phone.get("/api/auth/session").status_code == 200  # a refused password changes nothing
    assert admin.send("PUT", f"/api/admin/riders/{rider}/password", json={"password": NEW_PW}).json() == {"ok": True}
    assert phone.get("/api/auth/session").status_code == tablet.get("/api/auth/session").status_code == 401
    assert Browser(app).login("dev.r", NEW_PW).status_code == 200  # also right after too many wrong passwords
    assert Browser(app).login("dev.r", PW).status_code == 401
    assert admin.get("/api/auth/session").status_code == 200
    assert events(db)[1:] == [("admin1", "set_password", "dev.r")]


def test_a_sign_in_during_a_password_change_does_not_survive_it(app, admin, db, db_url, monkeypatch):
    """The sign-in has checked the old password but not saved its session yet: the change waits, then ends that session."""
    from routewise_api.routers import auth

    rider = admin.send("POST", "/api/admin/riders", json=BODY).json()["id"]
    checked, go, real = threading.Event(), threading.Event(), auth.new_token
    monkeypatch.setattr(auth, "new_token", lambda: (checked.set(), go.wait(30), real())[2])
    phone, done = Browser(app), []
    sign_in = threading.Thread(target=lambda: done.append(phone.send(
        "POST", "/api/auth/login", json={"username": "dev.r", "password": PW}).status_code))
    change = threading.Thread(target=lambda: done.append(
        admin.send("PUT", f"/api/admin/riders/{rider}/password", json={"password": NEW_PW}).status_code))
    engine = create_engine(db_url)
    sign_in.start()
    try:
        assert checked.wait(30)
        change.start()
        _wait_for_lock_waiters(engine, 1)
    finally:
        go.set()
        engine.dispose()
    sign_in.join(30), change.join(30)
    assert done == [200, 200]
    assert phone.get("/api/auth/session").status_code == 401


def test_deactivation_signs_the_rider_out_and_marks_their_round_out_of_date(world, db):  # noqa: F811
    w = world
    plan_now(w)
    rb, url = w.browsers["Rider C"], f"/api/admin/riders/{w.ids['Rider C']}/deactivate"
    version = db.get(DeliveryRound, w.rid).input_version
    r = w.admin.send("POST", url)
    assert r.status_code == 200 and r.json()["account_active"] is False and r.json()["rounds_invalidated"] == 1
    refused = rb.get("/api/auth/session")
    assert refused.status_code == 401 and refused.json()["detail"]["code"] == "account_disabled"  # the phone deletes its saved route
    assert rb.get("/api/rider/rounds").status_code == 401 and Browser(w.app).login("rider_c").status_code == 401
    assert w.browsers["Rider A"].get("/api/rider/rounds").status_code == 200
    assert w.admin.get(f"/api/admin/rounds/{w.rid}/plan").json()["out_of_date"] is True
    again = w.admin.send("POST", url)  # a second tap: nothing left to change, and nothing logged twice
    assert again.status_code == 200 and again.json()["rounds_invalidated"] == 0
    db.expire_all()
    assert db.get(DeliveryRound, w.rid).input_version == version + 1
    assert events(db) == [("admin1", "deactivate", "rider_c")]


def test_reactivation_allows_a_fresh_sign_in_and_leaves_the_plan_out_of_date(world, db):  # noqa: F811
    w = world
    plan_now(w)
    old, url = w.browsers["Rider C"], f"/api/admin/riders/{w.ids['Rider C']}"
    assert w.admin.send("POST", f"{url}/deactivate").status_code == 200
    for _ in range(5):  # tries while deactivated must not keep the rider locked out afterwards
        assert Browser(w.app).login("rider_c").status_code == 401
    db.expire_all()
    version = db.get(DeliveryRound, w.rid).input_version
    for _ in range(2):  # a second tap changes nothing and is not logged twice
        r = w.admin.send("POST", f"{url}/reactivate")
        assert r.status_code == 200 and r.json()["account_active"] is True and r.json()["username"] == "rider_c"
    assert old.get("/api/auth/session").status_code == 401  # the old session stays ended
    fresh = Browser(w.app)
    assert fresh.login("rider_c").status_code == 200 and fresh.get("/api/rider/rounds").status_code == 200
    assert events(db) == [("admin1", "deactivate", "rider_c"), ("admin1", "reactivate", "rider_c")]
    assert db.get(DeliveryRound, w.rid).input_version == version
    assert w.admin.get(f"/api/admin/rounds/{w.rid}/plan").json()["out_of_date"] is True
    plan_now(w)  # only a new plan makes the round usable again
    assert w.admin.get(f"/api/admin/rounds/{w.rid}/plan").json()["out_of_date"] is False


def test_the_portal_cannot_reach_an_admin_account(app, admin, db):
    make_user(app, "admin2", "admin")
    for user_id in db.scalars(select(User.id)):
        assert admin.send("POST", f"/api/admin/riders/{user_id}/deactivate").status_code == 404
        assert admin.send("POST", f"/api/admin/riders/{user_id}/reactivate").status_code == 404
        assert admin.send("PUT", f"/api/admin/riders/{user_id}/password", json={"password": NEW_PW}).status_code == 404
    assert admin.send("POST", "/api/admin/riders", json={**BODY, "role": "admin"}).status_code == 201
    assert db.scalar(select(User.role).where(User.username == "dev.r")) == "rider"
    assert set(db.scalars(select(User.username).where(User.role == "admin", User.active))) == {"admin1", "admin2"}


def test_the_last_active_admin_cannot_be_deactivated(app, admin, db, settings, monkeypatch, clock):
    monkeypatch.setattr("routewise_api.cli.load_settings", lambda: settings)
    make_user(app, "admin2", "admin")
    make_user(app, "rider1", "rider")  # an active rider does not count
    assert cli.main(["deactivate", "--username", "admin2"]) == 0
    with pytest.raises(SystemExit, match="last active admin"):
        cli.main(["deactivate", "--username", "admin1"])
    assert admin.get("/api/auth/session").status_code == 200  # still active and still signed in
    assert cli.main(["deactivate", "--username", "admin2"]) == 0  # already inactive: nothing to protect
    assert events(db) == [(None, "deactivate", "admin2")]


def test_two_admins_deactivated_at_the_same_time_leave_one(app, admin, db, db_url, clock):
    make_user(app, "admin2", "admin")
    ids = db.scalars(select(User.id)).all()
    db.rollback()
    engine, results = create_engine(db_url), []

    def run(user_id):
        with app.state.session_factory() as s:
            try:
                results.append(accounts.deactivate_user(s, user_id, clock(), actor_id=None).changed)
            except accounts.LastAdminError:
                results.append("last admin")

    holder = engine.connect()
    holder.execute(text("SELECT 1 FROM users ORDER BY id FOR UPDATE"))
    threads = [threading.Thread(target=run, args=(i,)) for i in ids]
    for t in threads:
        t.start()
    try:
        _wait_for_lock_waiters(engine, 2)
    finally:
        holder.rollback()
        holder.close()
    for t in threads:
        t.join(30)
    engine.dispose()
    assert sorted(map(str, results)) == ["True", "last admin"]
    assert len(db.scalars(select(User).where(User.active)).all()) == 1


def test_the_command_line_writes_the_same_audit_log(app, db, settings, monkeypatch):
    monkeypatch.setattr("routewise_api.cli.load_settings", lambda: settings)
    for argv, stdin in ((["create-user", "--username", "Rider9", "--role", "rider"], PW), (["set-password", "--username", "rider9"], NEW_PW),
                        (["deactivate", "--username", "rider9"], "")):
        monkeypatch.setattr("sys.stdin", io.StringIO(stdin + "\n"))
        assert cli.main(argv) == 0
    assert events(db) == [(None, a, "rider9") for a in ("create", "set_password", "deactivate")]


def test_passwords_are_only_stored_hashed_and_never_returned_or_logged(app, admin, db, caplog):
    caplog.set_level(logging.DEBUG)  # every logger, every level
    created = admin.send("POST", "/api/admin/riders", json=BODY)
    changed = admin.send("PUT", f"/api/admin/riders/{created.json()['id']}/password", json={"password": NEW_PW})
    refused = admin.send("POST", "/api/admin/riders", json={**BODY, "username": "bad name"})
    malformed = admin.send("PUT", f"/api/admin/riders/{created.json()['id']}/password", json={"password": [NEW_PW]})
    assert (created.status_code, changed.status_code, refused.status_code, malformed.status_code) == (201, 200, 422, 422)
    stored = db.scalar(select(User.password_hash).where(User.username == "dev.r"))
    assert stored.startswith("$argon2id$")
    answers = [r.text for r in (created, changed, refused, malformed, admin.get("/api/admin/riders"))]
    tables = db.scalars(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).all()
    rows = [str(row) for t in tables for row in db.execute(text(f'SELECT * FROM "{t}"')).all()]
    for where, texts in (("answer", answers), ("log", [r.getMessage() for r in caplog.records]), ("database", rows)):
        assert not any(p in t for p in (PW, NEW_PW) for t in texts), where
    assert not any("argon2" in t for t in answers + [r.getMessage() for r in caplog.records])


def test_a_database_error_does_not_print_its_parameters(app):
    with app.state.engine.connect() as conn, pytest.raises(Exception) as e:
        conn.execute(text("SELECT * FROM no_such_table WHERE x = :p"), {"p": PW})
    assert PW not in str(e.value)
