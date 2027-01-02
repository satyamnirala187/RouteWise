"""History: the last 15 rounds and their deliveries (read-only). Pure helpers; the endpoints are in routers/admin_history.py.

Older rounds are never deleted or hidden by this module's data, only not listed. Customer details are deleted after 30 days by retention.py; the order code then stands in the name's place."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

HISTORY_LIMIT = 15
MAX_ROWS = 500          # deliveries returned for one round; more are reported as truncated, never silently dropped
MAX_QUERY = 100
DELIVERY_TZ = ZoneInfo("Asia/Kolkata")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")  # not locale dependent


def round_label(created_at: datetime, now: datetime) -> tuple[str, str]:
    """('Today · Evening', 'search text') in IST: Morning before 12:00, Afternoon 12:00-15:59, Evening from 16:00."""
    local, today = created_at.astimezone(DELIVERY_TZ), now.astimezone(DELIVERY_TZ).date()
    d = local.date()
    part = "Morning" if local.hour < 12 else "Afternoon" if local.hour < 16 else "Evening"
    short = f"{d.day} {_MONTHS[d.month - 1]}"
    day = "Today" if d == today else "Yesterday" if d == today - timedelta(days=1) else short if d.year == today.year else f"{short} {d.year}"
    return f"{day} · {part}", f"{short} {d.year} {d.isoformat()}"


def round_matches(label: str, date_text: str, q: str) -> bool:
    """A search that names the round (its label or date) keeps all of its deliveries."""
    return q.lower() in f"{label} {date_text}".lower()


def like_pattern(q: str) -> str:
    """A contains-pattern for ILIKE ... ESCAPE '\\' in which %, _ and \\ in the search text are ordinary characters."""
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def photo_view(photo) -> dict | None:
    """What the office sees with a delivery photo: when and where it was taken. None: there is none, or it was deleted."""
    return {"time": clock_time(photo.taken_at), "lat": photo.lat, "lng": photo.lng, "accuracy_m": photo.accuracy_m} if photo.taken_at else None


def clock_time(completed_at: datetime | None) -> str | None:
    """HH:MM in IST, or None when the completion time is unknown (orders completed before it was recorded). Never invented."""
    return completed_at.astimezone(DELIVERY_TZ).strftime("%H:%M") if completed_at else None
