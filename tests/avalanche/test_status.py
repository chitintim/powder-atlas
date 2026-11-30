from datetime import UTC, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from powder_atlas.avalanche.status import bulletin_status

PARIS = ZoneInfo("Europe/Paris")
END = datetime(2026, 11, 29, 18, 0, tzinfo=PARIS)  # 17:00 UTC


def test_one_second_before_is_current():
    assert bulletin_status(END, datetime(2026, 11, 29, 16, 59, 59, tzinfo=UTC)) == ("current", None)


def test_at_the_end_instant_is_expired():
    assert bulletin_status(END, datetime(2026, 11, 29, 17, 0, tzinfo=UTC)) == ("expired", 0.0)


def test_hours_since_expiry():
    now = datetime(2026, 11, 30, 20, 0, tzinfo=UTC)
    assert bulletin_status(END, now) == ("expired", 27.0)


def test_time_zone_of_now_does_not_matter():
    tokyo = timezone(timedelta(hours=9))
    # 01:59 on 30 Nov in Tokyo is 16:59 UTC on 29 Nov: still current
    assert bulletin_status(END, datetime(2026, 11, 30, 1, 59, tzinfo=tokyo))[0] == "current"
    assert bulletin_status(END, datetime(2026, 11, 30, 2, 0, tzinfo=tokyo))[0] == "expired"
    # same wall-clock reading in two zones gives different answers
    assert bulletin_status(END, datetime(2026, 11, 29, 17, 30, tzinfo=PARIS))[0] == "current"
    assert bulletin_status(END, datetime(2026, 11, 29, 18, 30, tzinfo=PARIS))[0] == "expired"


def test_summer_time_offset():
    end = datetime(2026, 4, 13, 18, 0, tzinfo=PARIS)  # +02:00 -> 16:00 UTC
    assert bulletin_status(end, datetime(2026, 4, 13, 15, 59, tzinfo=UTC))[0] == "current"
    assert bulletin_status(end, datetime(2026, 4, 13, 16, 0, tzinfo=UTC))[0] == "expired"


def test_naive_datetimes_are_refused():
    with pytest.raises(ValueError):
        bulletin_status(END.replace(tzinfo=None), datetime(2026, 1, 1, tzinfo=UTC))
    with pytest.raises(ValueError):
        bulletin_status(END, datetime(2026, 1, 1))
