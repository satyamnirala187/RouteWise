"""Admin accounts in the portal: create, temporary password, forced change, reset, deactivate, and the last admin. Admin-only access and
CSRF on these routes are checked for every admin endpoint in test_permissions.py; two admins deactivated at once in test_account_deactivation.py."""

import logging

import pytest

from .conftest import Browser, make_user
from .test_rider_accounts import events

TEMP, OWN = "temporary-secret-1", "my-own-secret-22"
BODY = {"username": " Nina.A ", "password": TEMP}


def create(admin) -> str:
    r = admin.send("POST", "/api/admin/admins", json=BODY)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def signed_in(app, password, username="nina.a") -> Browser:
    b = Browser(app)
    assert b.login(username, password).status_code == 200
    return b


def own_password(b, password=OWN):
    return b.send("POST", "/api/auth/password", json={"password": password})


def active(admin) -> dict:
    return {a["username"]: a["account_active"] for a in admin.get("/api/admin/admins").json()}


def test_a_temporary_password_opens_nothing_but_its_replacement(app, admin, db):
    create(admin)
    b, elsewhere = signed_in(app, TEMP), signed_in(app, TEMP)
    assert b.get("/api/auth/session").json()["must_change_password"] is True
    for method, url in (("GET", "/api/admin/rounds"), ("GET", "/api/admin/admins"), ("POST", "/api/admin/admins")):
        r = b.send(method, url, json=BODY)
        assert r.status_code == 403 and r.json()["detail"]["code"] == "password_change_required"
    assert own_password(b, TEMP).status_code == 422 and own_password(b, "eleven-char").status_code == 422
    assert b.send("POST", "/api/auth/password", json={"password": OWN}, csrf=False).status_code == 403
    old_cookie = dict(b.client.cookies)
    assert own_password(b).status_code == 200
    session = b.get("/api/auth/session").json()   # signed in on, in a new session
    assert session["must_change_password"] is False and b.get("/api/admin/rounds").status_code == 200
    assert dict(b.client.cookies) != old_cookie and elsewhere.get("/api/auth/session").status_code == 401
    b.csrf = session["csrf_token"]
    assert own_password(b, "another-secret-333").status_code == 409   # only a temporary password is replaced here
    assert Browser(app).login("nina.a", TEMP).status_code == 401
    assert Browser(app).login("nina.a", OWN).status_code == 200
    assert events(db) == [("admin1", "create", "nina.a"), ("nina.a", "set_password", "nina.a")]


def test_create_refuses_a_taken_name_and_invalid_fields(admin, db):
    create(admin)
    for name in ("NINA.A", "admin1"):
        assert admin.send("POST", "/api/admin/admins", json={**BODY, "username": name}).status_code == 409
    for bad in ({"username": "ab"}, {"username": "has space"}, {"password": "eleven-char"}):
        r = admin.send("POST", "/api/admin/admins", json={**BODY, "username": "other", **bad})
        assert r.status_code == 422 and bad.get("password", TEMP) not in r.text
    assert len(events(db)) == 1


def test_a_reset_ends_the_sessions_and_asks_for_an_own_password_again(app, admin):
    url = f"/api/admin/admins/{create(admin)}/password"
    b = signed_in(app, TEMP)
    own_password(b)
    r = admin.send("PUT", url, json={"password": "temporary-secret-2"})
    assert r.status_code == 200 and r.json()["temporary_password"] is True
    assert b.get("/api/auth/session").status_code == 401 and Browser(app).login("nina.a", OWN).status_code == 401
    assert signed_in(app, "temporary-secret-2").get("/api/admin/rounds").status_code == 403


def test_a_session_ended_by_a_reset_cannot_still_set_its_own_password(app, admin, monkeypatch):
    """The reset is saved after the request was let in and before it holds the account."""
    from routewise_api import deps

    user_id, b = create(admin), signed_in(app, TEMP)
    real = deps.check_origin

    def reset_first(request, settings):
        real(request, settings)
        if request.url.path == "/api/auth/password":
            assert admin.send("PUT", f"/api/admin/admins/{user_id}/password", json={"password": "temporary-secret-2"}).status_code == 200

    monkeypatch.setattr(deps, "check_origin", reset_first)
    assert own_password(b).status_code == 401
    assert Browser(app).login("nina.a", OWN).status_code == 401 and Browser(app).login("nina.a", "temporary-secret-2").status_code == 200


def test_deactivation_signs_out_and_the_last_admin_is_protected(app, admin, db):
    nina = create(admin)
    b = signed_in(app, TEMP)
    own = next(a["id"] for a in admin.get("/api/admin/admins").json() if a["username"] == "admin1")
    r = admin.send("POST", f"/api/admin/admins/{nina}/deactivate")
    assert r.status_code == 200 and r.json()["account_active"] is False
    assert b.get("/api/auth/session").status_code == 401 and Browser(app).login("nina.a", TEMP).status_code == 401
    before = events(db)
    r = admin.send("POST", f"/api/admin/admins/{own}/deactivate")   # a deactivated admin does not count
    assert r.status_code == 422 and "last active admin" in r.json()["detail"]
    assert active(admin) == {"admin1": True, "nina.a": False} and events(db) == before


def test_an_admin_may_leave_once_there_is_another(app, admin):
    create(admin)
    own = next(a["id"] for a in admin.get("/api/admin/admins").json() if a["username"] == "admin1")
    assert admin.send("POST", f"/api/admin/admins/{own}/deactivate").status_code == 200
    assert admin.get("/api/admin/admins").status_code == 401
    b = signed_in(app, TEMP)
    own_password(b)
    assert active(b) == {"admin1": False, "nina.a": True}


@pytest.mark.parametrize("action", ["password", "deactivate"])
def test_the_admin_endpoints_never_reach_a_rider(app, admin, db, action):
    rider = make_user(app, "rider1", "rider")
    r = admin.send("PUT" if action == "password" else "POST", f"/api/admin/admins/{rider.id}/{action}", json={"password": TEMP})
    assert r.status_code == 404 and events(db) == [] and Browser(app).login("rider1").status_code == 200


def test_riders_are_never_asked_for_a_new_password(app, admin):
    make_user(app, "rider1", "rider")
    b = signed_in(app, "correct horse battery", "rider1")
    assert b.get("/api/auth/session").json()["must_change_password"] is False and own_password(b).status_code == 409


def test_no_password_reaches_the_log(app, admin, caplog):
    caplog.set_level(logging.DEBUG)
    user_id = create(admin)
    b = signed_in(app, TEMP)
    own_password(b)
    admin.send("PUT", f"/api/admin/admins/{user_id}/password", json={"password": "temporary-secret-2"})
    assert not [s for s in (TEMP, OWN, "temporary-secret-2") if s in caplog.text]
