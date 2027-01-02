"""Security recheck before hosting: parallel guessing, safe errors, clean logs, fail-closed settings, one rider's data."""

import json
import logging
import threading
import uuid
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text

from routewise_api.config import REPO_ROOT, _load_dotenv, load_settings
from routewise_api.main import SECURITY_HEADERS, create_app
from routewise_api.models import LoginFailure, Order, PlanningRun

from .conftest import ORIGIN, Browser, make_user
from .planning_world import plan_now, world  # noqa: F401  (fixture)
from .test_permissions import all_api_routes

ROW = ("Ananya Sharma", "00000077777")


def sign_in(app, username, password="wrong password!!"):
    return TestClient(app, raise_server_exceptions=False).post(
        "/api/auth/login", content=json.dumps({"username": username, "password": password}),
        headers={"Origin": ORIGIN, "Content-Type": "application/json"})


def test_guesses_sent_in_parallel_get_no_more_than_the_limit(app, db):
    make_user(app, "victim", "rider")
    got, start = [], threading.Barrier(20)

    def guess():
        start.wait()
        got.append(sign_in(app, "victim").status_code)
    threads = [threading.Thread(target=guess) for _ in range(20)]
    [t.start() for t in threads], [t.join() for t in threads]
    assert sorted(got) == [401] * 5 + [429] * 15
    assert db.scalar(select(func.count()).select_from(LoginFailure)) == 5


def test_guesses_across_many_usernames_are_limited_by_address(app):
    assert [sign_in(app, f"user{i}").status_code for i in range(21)] == [401] * 20 + [429]


def test_values_the_database_cannot_store_are_refused_not_a_crash(app, admin, world):  # noqa: F811
    assert sign_in(app, "a\0b").status_code == 422
    assert sign_in(app, "\u0130" * 64).status_code == 401           # longer once lower-cased; still counted as a failure
    o = admin.get(f"/api/admin/rounds/{world.rid}/orders").json()[0]
    r = admin.send("PATCH", f"/api/admin/orders/{o['id']}", json={"version": o["version"], "customer_name": "a\0b"})
    assert (r.status_code, r.json()) == (422, {"detail": "Invalid value"})
    assert admin.get(f"/api/admin/rounds/{world.rid}/orders").json()[0] == o


def test_an_unexpected_error_is_safe_for_the_browser_and_the_log(app, admin, db, world, caplog):  # noqa: F811
    @app.get("/api/boom")
    def boom():
        with app.state.engine.begin() as conn:   # a broken rule: PostgreSQL answers with the whole row
            conn.execute(text("UPDATE orders SET customer_name = :n, contact = :c, status = 'Lost'"), {"n": ROW[0], "c": ROW[1]})
    app.router.routes.insert(0, app.router.routes.pop())
    caplog.set_level(logging.DEBUG)
    r = TestClient(app).get("/api/boom?q=Ananya")
    assert (r.status_code, r.json()) == (500, {"detail": "Something went wrong"})
    assert all(r.headers[k] == v for k, v in SECURITY_HEADERS.items())
    assert r.headers["cache-control"] == "no-store"
    logged = "\n".join(logging.Formatter().format(x) for x in caplog.records if x.name != "httpx")   # httpx is the test client itself
    assert "unhandled IntegrityError (CheckViolation)" in logged and "test_security.py" in logged   # enough to find it
    assert not any(s in logged for s in (*ROW, "Failing row", "q=Ananya"))


def test_the_access_log_has_no_search_text(app, caplog):
    log = logging.getLogger("uvicorn.access")
    with caplog.at_level(logging.INFO, logger="uvicorn.access"):
        log.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:1", "GET", "/api/admin/history?q=Ananya%20Sharma", "1.1", 200)
    assert caplog.messages == ['127.0.0.1:1 - "GET /api/admin/history HTTP/1.1" 200']


def test_a_path_with_a_nul_is_not_found(app):
    from routewise_api.main import WEB_DIST
    if not WEB_DIST.is_dir():
        pytest.skip("frontend not built")
    assert TestClient(app).get("/%00").status_code == 404


@pytest.fixture
def production(monkeypatch, db_url):
    monkeypatch.setenv("ROUTEWISE_ENV", "production")
    monkeypatch.setenv("ROUTEWISE_ALLOWED_ORIGINS", "https://app.example")
    monkeypatch.delenv("ROUTEWISE_COOKIE_SECURE", raising=False)
    return monkeypatch


def test_production_settings_are_safe_by_default(production, clock):
    production.setenv("ROUTEWISE_COOKIE_SECURE", "")               # a blank line in the file means the default
    s = load_settings()
    assert (s.is_production, s.cookie_secure, s.cookie_name, s.allowed_origins) == (True, True, "__Host-rw_session", ("https://app.example",))
    prod = create_app(s, clock=clock)
    r = TestClient(prod, base_url="https://app.example").get("/api/auth/session")
    assert r.status_code == 401 and r.headers["strict-transport-security"] == "max-age=31536000"
    assert all(r.headers[k] == v for k, v in SECURITY_HEADERS.items())
    prod.state.planning.shutdown()
    prod.state.engine.dispose()


@pytest.mark.parametrize("name, value", [
    ("ROUTEWISE_ENV", "prod"), ("ROUTEWISE_ENV", "Production"), ("ROUTEWISE_ENV", "production  # note"),
    ("ROUTEWISE_COOKIE_SECURE", "false"), ("ROUTEWISE_SECRET_KEY", "short"),
    ("ROUTEWISE_ALLOWED_ORIGINS", ""), ("ROUTEWISE_ALLOWED_ORIGINS", "https://app.example,http://app.example")])
def test_an_unsafe_production_setting_refuses_to_start(production, name, value):
    production.setenv(name, value)
    with pytest.raises(RuntimeError):
        load_settings()


def test_the_example_settings_have_no_comment_inside_a_value(monkeypatch):
    loaded = {}
    monkeypatch.setattr("routewise_api.config.os.environ", loaded)
    _load_dotenv(REPO_ROOT / ".env.example")
    assert loaded["ROUTEWISE_ENV"] == "development" and not [k for k, v in loaded.items() if "#" in v]


def test_a_rider_outside_the_round_gets_nothing_from_any_endpoint(world, app, db):  # noqa: F811
    """Every rider endpoint, with the real ids of another rider's round, order and recalculation."""
    from .test_reroute import gps, reroute_now
    plan_now(world)
    reroute_now(world, "Rider A", gps())
    ids = {"round_id": world.rid, "order_id": str(db.scalar(select(Order.id))),
           "run_id": str(db.scalar(select(PlanningRun.id).where(PlanningRun.scope == "rider")))}
    make_user(app, "stranger", "rider")
    stranger = Browser(app)
    stranger.login("stranger")
    bodies = {"availability": {}, "offer": {"accept": True}, "destination": {"kind": "office"}, "confirm": {"config_version": 1},
              "status": {"status": "Completed", "expected_version": 1, "op_id": str(uuid.uuid4())},
              "reroute": {"origin": {"kind": "configured_start"}, "expected_plan_version": 1, "expected_revision": 0}}
    names = [n for n, in db.execute(select(Order.customer_name))]
    before = db.scalars(text("SELECT t::text FROM orders t ORDER BY id")).all()
    checked = 0
    for method, path in all_api_routes(app):
        if not path.startswith("/api/rider"):
            continue
        url = path.format(**ids)
        r = stranger.send(method, url, json=bodies.get(path.rsplit("/", 1)[1]) if method != "GET" else None)
        if "{" in path:
            assert r.status_code == 404, (method, path, r.status_code, r.text[:200])
            checked += 1
        else:
            assert r.status_code == 200 and (r.json() == [] or not r.json().get("rounds")), path
        assert not any(n in r.text for n in names), path
    assert checked >= 8
    db.rollback()
    assert db.scalars(text("SELECT t::text FROM orders t ORDER BY id")).all() == before
