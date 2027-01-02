"""Migrations round-trip and match the models; customer data stays out of logs and error echoes."""

import logging

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text

from routewise_api.models import Base

from .conftest import HEADER, PIN, alembic_config, reset_schema, upload, xlsx

EXPECTED_TABLES = {"users", "riders", "account_events", "status_operations", "sessions", "login_failures", "import_batches", "delivery_rounds",
                   "orders", "assignments", "depots", "round_riders", "rider_endpoints", "planning_runs",
                   "route_plans", "plan_routes", "plan_orders", "route_revisions", "revision_orders", "delivery_photos",
                   "alembic_version"}


def test_migrations_upgrade_downgrade_upgrade_and_match_models(db_url):
    reset_schema(db_url)
    cfg = alembic_config(db_url)
    command.upgrade(cfg, "head")
    eng = create_engine(db_url)
    assert set(inspect(eng).get_table_names()) == EXPECTED_TABLES
    with eng.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}), Base.metadata)
        assert diff == [], diff
        assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == "0013"
        checks = {r[0] for r in conn.execute(text("SELECT conname FROM pg_constraint WHERE contype = 'c'"))}
        assert {"ck_orders_status", "ck_users_role", "ck_orders_resolved_has_coords"} <= checks
    command.downgrade(cfg, "base")
    assert set(inspect(eng).get_table_names()) == {"alembic_version"}
    command.upgrade(cfg, "head")
    assert set(inspect(eng).get_table_names()) == EXPECTED_TABLES
    eng.dispose()


def test_0007_backfills_planned_rounds_as_issued_and_leaves_the_others(db_url):
    reset_schema(db_url)
    cfg = alembic_config(db_url)
    command.upgrade(cfg, "0006")
    eng = create_engine(db_url)
    with eng.begin() as conn:
        conn.execute(text("""
            INSERT INTO users (id, username, role, password_hash) VALUES ('00000000-0000-0000-0000-000000000001', 'a', 'admin', 'x');
            INSERT INTO delivery_rounds (id, name, created_by) SELECT ('00000000-0000-0000-0000-00000000001' || n)::uuid, 'r' || n,
                '00000000-0000-0000-0000-000000000001' FROM generate_series(1, 2) n;
            INSERT INTO planning_runs (id, round_id, state, requested_by, requested_at, input_version, input_fingerprint, mode)
                SELECT ('00000000-0000-0000-0000-00000000002' || n)::uuid, '00000000-0000-0000-0000-000000000011', 'succeeded',
                '00000000-0000-0000-0000-000000000001', now(), 1, 'x', 'smart' FROM generate_series(1, 2) n;
            INSERT INTO route_plans (id, round_id, version, run_id, is_current, mode, input_version, input_fingerprint, route_version,
                distance_label, provenance, warnings, summary, created_by, created_at)
                SELECT ('00000000-0000-0000-0000-00000000003' || n)::uuid, '00000000-0000-0000-0000-000000000011', n,
                ('00000000-0000-0000-0000-00000000002' || n)::uuid, n = 2, 'smart', 1, 'x', 1, 'x', '{}', '[]', '{}',
                '00000000-0000-0000-0000-000000000001', ('2026-12-0' || n || ' 09:00+00')::timestamptz FROM generate_series(1, 2) n
        """))
    command.upgrade(cfg, "head")
    with eng.connect() as conn:
        issued = dict(conn.execute(text("SELECT name, to_char(issued_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') FROM delivery_rounds")).all())
    eng.dispose()
    reset_schema(db_url)
    command.upgrade(cfg, "head")   # the session's schema again, empty
    assert issued == {"r1": "2026-12-01 09:00", "r2": None}   # the first plan's time; a round never planned stays unissued


SECRETS = ["Test Customer Privacy", "00000077777", "Privacy Product", "Use the side door"]


def test_customer_details_never_reach_logs(admin, caplog):
    caplog.set_level(logging.DEBUG)  # every logger, every level
    data = xlsx([HEADER, [SECRETS[0], SECRETS[2], SECRETS[1], PIN, SECRETS[3]],
                 [SECRETS[0], SECRETS[2], "bad contact!", PIN, None]])
    p = upload(admin, data).json()
    admin.send("POST", f"/api/admin/imports/{p['id']}/commit")
    rid = admin.get("/api/admin/rounds").json()
    log_text = "\n".join(r.getMessage() for r in caplog.records)
    assert not any(s in log_text for s in SECRETS)


def test_validation_errors_do_not_echo_submitted_values(admin):
    r = admin.send("PATCH", "/api/admin/orders/00000000-0000-0000-0000-000000000000",
                   json={"version": "not-a-number", "contact": "00000077777"})
    assert r.status_code == 422 and "00000077777" not in r.text and "not-a-number" not in r.text


def test_api_responses_are_not_cacheable(admin):
    r = admin.get("/api/admin/rounds")
    assert r.headers["cache-control"] == "no-store"
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]


def test_spa_fallback_never_serves_files_outside_the_build(app):
    """With a built frontend, unknown paths get index.html; traversal never reaches repo files."""
    import pytest
    from fastapi.testclient import TestClient

    from routewise_api.main import WEB_DIST

    if not WEB_DIST.is_dir():
        pytest.skip("frontend not built (npm run build); SPA fallback inactive")
    c = TestClient(app)
    for path in ("/%2e%2e/%2e%2e/%2e%2e/.env", "/..%2f..%2f..%2f.env", "/%2e%2e/%2e%2e/%2e%2e/services/api/alembic.ini",
                 "/assets/..%2f..%2f..%2f..%2f.env"):
        r = c.get(path)
        assert "ROUTEWISE_SECRET_KEY" not in r.text and "DATABASE_URL" not in r.text and "sqlalchemy" not in r.text, path
    assert "<title>RouteWise</title>" in c.get("/admin/import").text
    assert c.get("/api/not-a-route").status_code == 404


def test_0011_changes_no_old_round_and_a_rollback_never_calls_a_closed_order_completed(db_url):
    reset_schema(db_url)
    cfg = alembic_config(db_url)
    command.upgrade(cfg, "0010")
    eng = create_engine(db_url)
    with eng.begin() as conn:
        conn.execute(text("""
            INSERT INTO users (id, username, role, password_hash) VALUES ('00000000-0000-0000-0000-000000000001', 'a', 'admin', 'x');
            INSERT INTO delivery_rounds (id, name, created_by) VALUES ('00000000-0000-0000-0000-000000000011', 'old', '00000000-0000-0000-0000-000000000001');
            INSERT INTO orders (id, order_code, round_id, source_row, customer_name, product, contact, location_link, location_state)
                VALUES (gen_random_uuid(), 'RW-1', '00000000-0000-0000-0000-000000000011', 2, 'c', 'p', '0', '', 'needs_correction')"""))
    command.upgrade(cfg, "head")
    with eng.begin() as conn:
        assert conn.execute(text("SELECT mode FROM delivery_rounds")).scalar_one() == "smart"   # only new rounds start in equal mode
        assert conn.execute(text("SELECT place, quantity, must_change_password FROM delivery_rounds, orders, users")).one() == (None, None, False)   # 0012 makes nothing up
        conn.execute(text("UPDATE orders SET status = 'Not delivered', not_delivered_reason = 'Shop closed'"))
    command.downgrade(cfg, "0010")
    with eng.connect() as conn:
        assert conn.execute(text("SELECT status FROM orders")).scalar_one() == "Postponed"
    eng.dispose()
    reset_schema(db_url)
    command.upgrade(cfg, "head")


def test_0002_upgrades_existing_phase1_data_and_downgrades_cleanly(db_url):
    """Rounds and riders created before 2A get version 1; downgrading removes only 2A objects."""
    reset_schema(db_url)
    cfg = alembic_config(db_url)
    command.upgrade(cfg, "0001")
    eng = create_engine(db_url)
    with eng.begin() as conn:
        uid = conn.execute(text("INSERT INTO users (id, username, role, password_hash) VALUES "
                                "(gen_random_uuid(), 'old_rider', 'rider', 'x') RETURNING id")).scalar_one()
        conn.execute(text("INSERT INTO riders (id, user_id, display_name, vehicle) VALUES "
                          "(gen_random_uuid(), :u, 'Old Rider', 'bike')"), {"u": uid})
        conn.execute(text("INSERT INTO delivery_rounds (id, name, created_by) VALUES (gen_random_uuid(), 'old', :u)"),
                     {"u": uid})
    command.upgrade(cfg, "0002")
    with eng.connect() as conn:
        assert conn.execute(text("SELECT input_version FROM delivery_rounds")).scalar_one() == 1
        assert conn.execute(text("SELECT version FROM riders")).scalar_one() == 1
        indexes = {i["name"] for i in inspect(conn).get_indexes("round_riders")}
        assert "ix_round_riders_rider_id" in indexes
    command.downgrade(cfg, "0001")
    insp = inspect(eng)
    assert not {"depots", "round_riders", "rider_endpoints"} & set(insp.get_table_names())
    assert "input_version" not in {c["name"] for c in insp.get_columns("delivery_rounds")}
    with eng.connect() as conn:
        assert conn.execute(text("SELECT display_name FROM riders")).scalar_one() == "Old Rider"
        assert conn.execute(text("SELECT count(*) FROM delivery_rounds")).scalar_one() == 1
    eng.dispose()
    reset_schema(db_url)
    command.upgrade(cfg, "head")
