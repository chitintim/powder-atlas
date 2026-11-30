"""Current-or-expired logic. An expired bulletin is never reported as current."""

from __future__ import annotations

from datetime import datetime
from typing import Literal


def bulletin_status(
    valid_until: datetime, now: datetime
) -> tuple[Literal["current", "expired"], float | None]:
    """Return ("current", None) while now is before valid_until, else ("expired", hours).

    Both datetimes must carry a time zone; they are compared as instants, so
    local offsets do not matter. At the exact end instant the bulletin is expired.
    """
    if valid_until.tzinfo is None or now.tzinfo is None:
        raise ValueError("valid_until and now must be timezone-aware")
    if now < valid_until:
        return "current", None
    hours = (now - valid_until).total_seconds() / 3600
    return "expired", round(hours, 1)
