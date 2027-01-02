"""Admin-only endpoints: Excel import (preview → commit), rounds, order editing and pins."""

from __future__ import annotations

import threading
import time
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DBSession

from ..config import Settings
from ..deps import CurrentUser, get_db, get_now, get_settings, require_admin
from ..history import round_label
from ..importer import MAX_FILE_BYTES, parse_workbook
from ..locations import LocationResult, manual_pin, resolve_link
from ..models import MAX_QUANTITY, NOT_DELIVERED, Assignment, DeliveryRound, ImportBatch, Order, Place
from ..orders import (
    apply_location,
    next_order_code,
    order_view,
    readiness_blockers,
    set_status,
    validate_status,
    validate_text,
)
from .. import stop_groups
from ..retention import DELETED_NOTE
from ..riders import bump_round_input, configuration_blockers

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

PREVIEW_TTL = timedelta(hours=1)
DELIVERY_TZ = ZoneInfo("Asia/Kolkata")
MAX_SHORT_LINKS_PER_IMPORT = 100
_import_slots_lock = threading.Lock()


def _import_slots(request: Request) -> threading.BoundedSemaphore:
    with _import_slots_lock:
        slots = getattr(request.app.state, "import_slots", None)
        if slots is None:
            slots = request.app.state.import_slots = threading.BoundedSemaphore(
                request.app.state.settings.max_concurrent_imports)
        return slots


# ------------------------------------------------------------------ imports


def _preview_view(batch: ImportBatch) -> dict:
    return {"id": str(batch.id), "state": batch.state, "filename": batch.filename,
            "expires_at": batch.expires_at.isoformat(), "summary": batch.summary, "rows": batch.rows or []}


@router.post("/imports", status_code=status.HTTP_201_CREATED)
def upload_import(  # sync on purpose: FastAPI runs it on a worker thread, never on the event loop
    request: Request,
    file: UploadFile = File(...),
    current: CurrentUser = Depends(require_admin),
    db: DBSession = Depends(get_db, scope="function"),
    settings: Settings = Depends(get_settings),
    now: datetime = Depends(get_now),
) -> dict:
    filename = (file.filename or "upload.xlsx")[-255:]
    if not filename.lower().endswith(".xlsx"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, {"file_errors": ["Upload an .xlsx workbook."]})
    slots = _import_slots(request)
    if not slots.acquire(blocking=False):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Another import is being checked; try again in a moment")
    try:
        data = file.file.read(MAX_FILE_BYTES + 1)  # bounded read (body also capped while streaming)
        return _build_preview(data, filename, current, db, settings, now)
    finally:
        slots.release()


def _build_preview(data: bytes, filename: str, current: CurrentUser, db: DBSession, settings: Settings,
                   now: datetime) -> dict:
    parsed = parse_workbook(data)
    rows_out = []
    short_links = 0
    deadline = time.monotonic() + settings.import_link_budget_s  # total for every link check in this import
    for row in parsed.rows:
        loc_out = None
        link = row.values.get("location") or ""
        if not any(i["field"] == "location" and i["severity"] == "error" for i in row.issues):
            budget_left = time.monotonic() < deadline and short_links < MAX_SHORT_LINKS_PER_IMPORT
            allow = settings.resolve_short_links and budget_left
            reason = "link checks disabled" if not settings.resolve_short_links else "per-import link-check limit reached"
            loc = resolve_link(link, allow_network=allow, offline_reason=reason, deadline=deadline)
            if loc.note.startswith("short link") or loc.source == "short_link":
                short_links += 1
            loc_out = {"state": loc.state, "lat": loc.lat, "lng": loc.lng, "source": loc.source, "note": loc.note,
                       "in_service_area": settings.service_area.contains(loc.lat, loc.lng) if loc.resolved else None}
            if not loc.resolved:
                row.add("warning", "location", f"Location needs a pin: {loc.note}.")
            elif not loc_out["in_service_area"]:
                row.add("warning", "location", "Pin is outside the DU North Campus service area; check it.")
        rows_out.append({"row": row.row, "values": row.values, "issues": row.issues, "location": loc_out})
    errors = sum(1 for r in parsed.rows if r.has_error)
    summary = {
        "file_errors": parsed.file_errors,
        "file_warnings": parsed.file_warnings,
        "header_row": parsed.header_row,
        "mapping": parsed.mapping,
        "ignored_columns": parsed.ignored_columns,
        "total_rows": len(parsed.rows),
        "rows_with_errors": errors,
        "rows_with_warnings": sum(1 for r in parsed.rows if any(i["severity"] == "warning" for i in r.issues)),
        "needs_pin": sum(1 for r in rows_out if r["location"] and r["location"]["state"] != "resolved"),
        "can_commit": not parsed.file_errors and errors == 0 and len(parsed.rows) > 0,
    }
    batch = ImportBatch(created_by=current.user.id, expires_at=now + PREVIEW_TTL, state="preview",
                        filename=filename, summary=summary, rows=rows_out)
    db.add(batch)
    db.flush()
    return _preview_view(batch)


def _get_preview(db: DBSession, import_id: uuid.UUID, now: datetime) -> ImportBatch:
    """Row-locked read (SELECT ... FOR UPDATE). Every state transition (commit, discard,
    expiry) happens under this lock, so concurrent requests serialise on the batch row and
    the loser sees the winner's committed state. The lock is released when get_db commits,
    which happens before the response is sent."""
    batch = db.get(ImportBatch, import_id, with_for_update=True, populate_existing=True)
    if batch is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Import not found")
    if batch.state == "preview" and batch.expires_at < now:
        batch.state, batch.rows = "discarded", None
        db.commit()
        raise HTTPException(status.HTTP_410_GONE, "This preview expired; upload the file again")
    return batch


@router.get("/imports/{import_id}")
def get_import(import_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    return _preview_view(_get_preview(db, import_id, now))


def _new_order(db: DBSession, round_id: uuid.UUID, source_row: int, name: str, product: str, quantity: int, contact: str,
               instructions: str | None, link: str, loc: LocationResult) -> Order:
    order = Order(order_code=next_order_code(db), round_id=round_id, source_row=source_row, customer_name=name,
                  product=product, quantity=quantity, contact=contact, instructions=instructions, location_link=link, status="Pending")
    apply_location(order, loc)
    db.add(order)
    return order


class CommitIn(BaseModel):
    partial: StrictBool = False  # true only when the admin chose to import the valid rows and skip the others


@router.post("/imports/{import_id}/commit")
def commit_import(
    import_id: uuid.UUID,
    body: CommitIn = CommitIn(),
    current: CurrentUser = Depends(require_admin),
    db: DBSession = Depends(get_db, scope="function"),
    now: datetime = Depends(get_now),
) -> dict:
    batch = _get_preview(db, import_id, now)
    if batch.state != "preview":
        raise HTTPException(status.HTTP_409_CONFLICT, "This import was already saved or discarded")
    errors = {r["row"]: [i["message"] for i in r["issues"] if i["severity"] == "error"] for r in batch.rows or []}
    valid = [r for r in batch.rows or [] if not errors[r["row"]]]
    if not (batch.summary.get("can_commit") or (body.partial and valid and not batch.summary["file_errors"])):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Fix the errors shown in the preview, then upload again")
    local = now.astimezone(DELIVERY_TZ)  # admins read times in Delhi, not UTC
    rnd = DeliveryRound(name=f"Import {local:%d %b %Y %H:%M} IST — {batch.filename}"[:120], created_by=current.user.id,
                        place=valid[0]["values"]["place"])  # every row has the same one, or the file was refused
    db.add(rnd)
    db.flush()
    for r in valid:
        v, loc = r["values"], r["location"] or {}
        _new_order(db, rnd.id, r["row"], v["name"], v["product"], int(v["quantity"]), v["contact"], v.get("instructions"), v["location"] or "",
                   LocationResult(loc.get("state", "needs_correction"), loc.get("lat"), loc.get("lng"),
                                  loc.get("source"), loc.get("note") or "location not checked"))
    # The fix queue: row numbers and reasons only. The reasons are the importer's own words, never a cell's content.
    skipped = [{"row": n, "reasons": reasons} for n, reasons in errors.items() if reasons]
    batch.summary = {**batch.summary, "skipped": skipped}
    batch.state, batch.rows, batch.round_id = "committed", None, rnd.id  # drop the duplicate copy of customer data
    db.flush()
    count = db.scalar(select(func.count()).select_from(Order).where(Order.round_id == rnd.id))
    return {"round_id": str(rnd.id), "orders_created": count, "skipped": len(skipped)}


@router.delete("/imports/{import_id}")
def discard_import(import_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> dict:
    batch = _get_preview(db, import_id, now)
    if batch.state != "preview":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a preview can be discarded")
    batch.state, batch.rows = "discarded", None
    return {"ok": True}


# ------------------------------------------------------------------ fix queue: rows a partial import skipped


@router.get("/rounds/{round_id}/skipped-rows")
def skipped_rows(round_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function")) -> list[dict]:
    if db.get(DeliveryRound, round_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")
    batch = db.scalar(select(ImportBatch).where(ImportBatch.round_id == round_id))
    return batch.summary.get("skipped", []) if batch else []


class SkippedRowIn(BaseModel):
    customer_name: str = Field(max_length=1000)
    product: str = Field(max_length=2000)
    quantity: int = Field(ge=1, le=MAX_QUANTITY)
    place: Place | None = None  # required in a round that has a place
    contact: str = Field(max_length=200)
    location_link: str = Field(default="", max_length=2048)
    instructions: str | None = Field(default=None, max_length=4000)


@router.post("/rounds/{round_id}/skipped-rows/{row}", status_code=status.HTTP_201_CREATED)
def add_skipped_row(round_id: uuid.UUID, row: int, body: SkippedRowIn, db: DBSession = Depends(get_db, scope="function"),
                    settings: Settings = Depends(get_settings)) -> dict:
    """The admin completes one skipped row: it becomes an order of the same round and leaves the queue. The
    batch row lock makes a repeated request find the row gone (404), so it never adds a second order."""
    batch = db.scalar(select(ImportBatch).where(ImportBatch.round_id == round_id).with_for_update())
    queue = batch.summary.get("skipped", []) if batch else []
    left = [s for s in queue if s["row"] != row]
    if len(left) == len(queue):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This row is no longer waiting to be fixed")
    place = db.scalar(select(DeliveryRound.place).where(DeliveryRound.id == round_id))
    if place and body.place != place:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"This round is Place {place} only; an order from another place needs its own round")
    try:
        name = validate_text("name", body.customer_name, required=True)
        product = validate_text("product", body.product, required=True)
        contact = validate_text("contact", body.contact, required=True)
        instructions = validate_text("instructions", body.instructions, required=False)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    link = body.location_link.strip()
    loc = resolve_link(link, allow_network=settings.resolve_short_links, deadline=time.monotonic() + settings.link_budget_s)
    order = _new_order(db, round_id, row, name, product, body.quantity, contact, instructions, link, loc)
    batch.summary = {**batch.summary, "skipped": left}
    db.flush()
    bump_round_input(db, round_id)
    return admin_order_view(db, order, settings)


# ------------------------------------------------------------------ rounds and orders


@router.get("/rounds")
def list_rounds(db: DBSession = Depends(get_db, scope="function"), now: datetime = Depends(get_now)) -> list[dict]:
    rows = db.execute(
        select(DeliveryRound, func.count(Order.id),
               func.count(Order.id).filter(Order.location_state != "resolved", Order.status != NOT_DELIVERED))
        .outerjoin(Order, Order.round_id == DeliveryRound.id)
        .group_by(DeliveryRound.id).order_by(DeliveryRound.created_at.desc())
    ).all()
    return [{"id": str(r.id), "name": r.name, "label": round_label(r.created_at, now)[0], "created_at": r.created_at.isoformat(),
             "place": r.place, "orders": n, "needs_pin": pins} for r, n, pins in rows]


@router.get("/rounds/{round_id}/orders")
def list_orders(round_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function"), settings: Settings = Depends(get_settings)) -> list[dict]:
    if db.get(DeliveryRound, round_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")
    rows = db.execute(select(Order, Assignment.rider_id).outerjoin(Assignment, Assignment.order_id == Order.id)
                      .where(Order.round_id == round_id).order_by(Order.source_row)).all()
    groups = stop_groups.stop_group_fields([o for o, _ in rows], settings.service_area)
    return [order_view(o, settings.service_area, owner) | groups[o.id] for o, owner in rows]


@router.get("/rounds/{round_id}/readiness")
def round_readiness(round_id: uuid.UUID, db: DBSession = Depends(get_db, scope="function"), settings: Settings = Depends(get_settings)) -> dict:
    """Planning gate. `blockers` keeps its Phase 1 meaning: order-location blockers.
    `configuration_blockers` adds the rider side: participating riders, depots, starts,
    destinations and current confirmations. `mode` and `planning_limits` (2C) let the planning
    screen explain the run before it is requested; optimize still enforces every rule itself.
    No destination coordinates are returned."""
    rnd = db.get(DeliveryRound, round_id)
    if rnd is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Round not found")
    orders = db.scalars(select(Order).where(Order.round_id == round_id)).all()
    blockers = readiness_blockers(list(orders), settings.service_area)
    orders_ready = not blockers and len(orders) > 0
    config_blockers, riders = configuration_blockers(db, round_id, settings.service_area)
    limits = settings.planning
    return {"ready": orders_ready and not config_blockers, "orders": len(orders), "orders_ready": orders_ready,
            "blockers": blockers, "configuration_blockers": config_blockers, "riders": riders,
            "input_version": rnd.input_version, "mode": rnd.mode,
            "pending_orders": sum(1 for o in orders if o.status == "Pending"),
            "planning_limits": {"max_pending_orders": limits.max_pending_orders, "max_riders": limits.max_riders,
                                "max_locations": limits.max_locations, "solve_seconds": limits.solve_seconds}}


class OrderPatch(BaseModel):
    version: int
    customer_name: str | None = Field(default=None, max_length=1000)
    product: str | None = Field(default=None, max_length=2000)
    quantity: int | None = Field(default=None, ge=1, le=MAX_QUANTITY)
    contact: str | None = Field(default=None, max_length=200)
    instructions: str | None = Field(default=None, max_length=4000)
    clear_instructions: bool = False
    status: str | None = None
    not_delivered_reason: str | None = Field(default=None, max_length=1000)  # required with status Not delivered


class PinIn(BaseModel):
    version: int
    lat: float
    lng: float


class LinkIn(BaseModel):
    version: int
    link: str = Field(min_length=1, max_length=2048)


def admin_order_view(db: DBSession, order: Order, settings: Settings, groups: dict | None = None) -> dict:
    """One order as the admin sees it, with its stop group and same-pin orders (4C; order codes only).
    `groups` is `stop_groups.stop_group_fields` of the round, for callers that render many orders."""
    if groups is None:
        groups = stop_groups.fields_for_round(db, order.round_id, settings.service_area)
    return order_view(order, settings.service_area, db.scalar(select(Assignment.rider_id)
                                                              .where(Assignment.order_id == order.id))) | groups[order.id]


def _refuse_purged(db: DBSession, order: Order) -> None:
    """Checked under the order's lock, which the purge also takes: no customer data enters a round that is already purged."""
    if db.scalar(select(DeliveryRound.purged_at).where(DeliveryRound.id == order.round_id)) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{DELETED_NOTE}. This order can no longer be changed.")


def _locked_order(db: DBSession, order_id: uuid.UUID, version: int) -> Order:
    # FOR NO KEY UPDATE: serialises order edits but never blocks the KEY SHARE locks that plan
    # commits take through foreign keys while holding the round lock (no deadlock cycle).
    order = db.get(Order, order_id, with_for_update={"key_share": True})
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    _refuse_purged(db, order)
    if order.version != version:
        raise HTTPException(status.HTTP_409_CONFLICT, "This order changed since you opened it; reload and try again")
    return order


def _locked_for_pin(db: DBSession, order_id: uuid.UUID, version: int) -> tuple[Order, dict]:
    """The order about to get a new pin, locked together with its stop group (4C), version-checked."""
    locked = stop_groups.lock_for_pin_edit(db, order_id)
    if locked is None or order_id not in locked:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    order = locked[order_id]
    _refuse_purged(db, order)
    if order.version != version:
        raise HTTPException(status.HTTP_409_CONFLICT, "This order changed since you opened it; reload and try again")
    if order.building_id is not None and not stop_groups.member_ids(db, order.round_id, order.building_id) <= set(locked):
        raise HTTPException(status.HTTP_409_CONFLICT, "This order's stop group changed; reload and try again")  # a member was not locked
    return order, locked


def _with_group_notice(view: dict, notice: dict | None) -> dict:
    if notice:  # a pin edit took the order out of its stop group: say so, in words
        view["stop_group_notice"], view["stop_group_freed"] = notice["message"], notice["freed"]
    return view


def _bump(order: Order, now: datetime) -> None:
    order.version += 1
    order.updated_at = now


def _planning_fields(order: Order) -> tuple:
    return order.location_state, order.lat, order.lng, order.status


def _bump_if_planning_input_changed(db: DBSession, order: Order, before: tuple) -> None:
    """Pins and statuses are planning input; customer text is not, and never touches any
    rider's confirmation either."""
    if _planning_fields(order) != before:
        bump_round_input(db, order.round_id)


@router.patch("/orders/{order_id}")
def edit_order(order_id: uuid.UUID, body: OrderPatch, current: CurrentUser = Depends(require_admin),
               db: DBSession = Depends(get_db, scope="function"),
               settings: Settings = Depends(get_settings), now: datetime = Depends(get_now)) -> dict:
    order = _locked_order(db, order_id, body.version)
    before = order.status
    try:
        if body.customer_name is not None:
            order.customer_name = validate_text("name", body.customer_name, required=True)
        if body.product is not None:
            order.product = validate_text("product", body.product, required=True)
        if body.quantity is not None:
            order.quantity = body.quantity
        if body.contact is not None:
            order.contact = validate_text("contact", body.contact, required=True)
        if body.clear_instructions:
            order.instructions = None
        elif body.instructions is not None:
            order.instructions = validate_text("instructions", body.instructions, required=False)
        if body.status is not None:
            set_status(order, validate_status(body.status), current.user.id, now)
            order.not_delivered_reason = (validate_text("reason", body.not_delivered_reason, required=True)
                                          if order.status == NOT_DELIVERED else None)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    _bump(order, now)
    if order.status != before:   # planning input; customer text is not, and never touches any rider's confirmation either
        bump_round_input(db, order.round_id, route=order.status != NOT_DELIVERED)
    return admin_order_view(db, order, settings)


@router.post("/orders/{order_id}/pin")
def set_manual_pin(order_id: uuid.UUID, body: PinIn, db: DBSession = Depends(get_db, scope="function"),
                   settings: Settings = Depends(get_settings), now: datetime = Depends(get_now)) -> dict:
    order, locked = _locked_for_pin(db, order_id, body.version)
    loc = manual_pin(body.lat, body.lng)
    if not loc.resolved:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, loc.note)
    before, before_pin = _planning_fields(order), stop_groups.pin_of(order)
    apply_location(order, loc)
    notice = stop_groups.leave_group_on_pin_change(order, locked, before_pin, now)  # 4C: an actual pin change leaves the group
    _bump(order, now)
    _bump_if_planning_input_changed(db, order, before)
    view = _with_group_notice(admin_order_view(db, order, settings), notice)
    if not view["location"]["in_service_area"]:
        view["warning"] = "This pin is outside the DU North Campus service area and will block planning."
    return view


@router.post("/orders/{order_id}/location-link")
def set_location_link(order_id: uuid.UUID, body: LinkIn, db: DBSession = Depends(get_db, scope="function"),
                      settings: Settings = Depends(get_settings), now: datetime = Depends(get_now)) -> dict:
    order, locked = _locked_for_pin(db, order_id, body.version)
    before, before_pin = _planning_fields(order), stop_groups.pin_of(order)
    order.location_link = body.link.strip()
    deadline = time.monotonic() + settings.link_budget_s
    apply_location(order, resolve_link(order.location_link, allow_network=settings.resolve_short_links,
                                       deadline=deadline))
    notice = stop_groups.leave_group_on_pin_change(order, locked, before_pin, now)  # same pin: stays grouped
    _bump(order, now)
    _bump_if_planning_input_changed(db, order, before)
    return _with_group_notice(admin_order_view(db, order, settings), notice)
