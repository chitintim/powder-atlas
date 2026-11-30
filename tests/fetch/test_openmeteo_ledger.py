"""The shared on-disk Open-Meteo allowance (daily and hourly caps, blocked_until, ml ledger)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from test_openmeteo import HOURLY, ok

from powder_atlas.fetch.openmeteo import (
    BudgetExceeded,
    OpenMeteoClient,
    OpenMeteoError,
    RateLimitBlocked,
    RateLimited,
)

NOW = datetime(2026, 11, 30, 12, tzinfo=UTC)


def make(tmp_path, handler, *, now=NOW, **kw):
    calls = []

    def wrapped(request):
        calls.append(request)
        return handler(request)

    kw.setdefault("ledger_paths", [tmp_path / "ledger.jsonl", tmp_path / "other.jsonl"])
    client = OpenMeteoClient(
        tmp_path,
        transport=httpx.MockTransport(wrapped),
        sleep=lambda s: None,
        now=lambda: now,
        **kw,
    )
    return client, calls


def write(path, *records):
    with open(path, "a", encoding="utf-8") as fh:
        for r in records:
            fh.write(json.dumps(r) + "\n")


def spend(ts: datetime, cost: float) -> dict:
    return {"ts": ts.timestamp(), "cost": cost}


def test_request_is_appended_to_the_ledger(tmp_path):
    client, _ = make(tmp_path, ok)
    client.forecast([1.0], [2.0], "a", HOURLY)
    rows = [json.loads(x) for x in (tmp_path / "ledger.jsonl").read_text().splitlines()]
    assert len(rows) == 1 and rows[0]["cost"] == pytest.approx(0.2)
    assert rows[0]["ts"] == NOW.timestamp()


def test_daily_cap_counts_other_processes_and_the_ml_ledger(tmp_path):
    write(tmp_path / "ledger.jsonl", spend(NOW - timedelta(hours=5), 4000))
    write(tmp_path / "other.jsonl", spend(NOW - timedelta(hours=3), 3998))
    client, calls = make(tmp_path, ok, daily_cap=8000, hourly_cap=5000)
    with pytest.raises(BudgetExceeded, match="daily cap"):
        client.forecast([1.0], [2.0], "a", HOURLY * 10)  # estimate 2.0 -> 7998 + 2.6 > 8000
    assert calls == []


def test_yesterday_does_not_count_towards_today(tmp_path):
    write(tmp_path / "ledger.jsonl", spend(datetime(2026, 11, 29, 23, 59, tzinfo=UTC), 9000))
    client, calls = make(tmp_path, ok, hourly_cap=5000)
    client.forecast([1.0], [2.0], "a", HOURLY)
    assert len(calls) == 1


def test_hourly_cap(tmp_path):
    write(tmp_path / "other.jsonl", spend(NOW - timedelta(minutes=30), 3999.5))
    client, calls = make(tmp_path, ok)
    with pytest.raises(BudgetExceeded, match="hourly cap"):
        client.forecast([1.0], [2.0], "a", HOURLY * 10)
    assert calls == []
    # the same spend an hour and a minute ago no longer counts
    (tmp_path / "other.jsonl").write_text("")
    write(tmp_path / "other.jsonl", spend(NOW - timedelta(minutes=61), 3999.5))
    client.forecast([1.0], [2.0], "a", HOURLY * 10)
    assert len(calls) == 1


def test_cache_hits_do_not_need_allowance(tmp_path):
    client, calls = make(tmp_path, ok)
    client.forecast([1.0], [2.0], "a", HOURLY)
    write(tmp_path / "ledger.jsonl", spend(NOW, 99999))
    client.forecast([1.0], [2.0], "a", HOURLY)  # served from cache
    assert len(calls) == 1


def test_429_persists_blocked_until_from_retry_after(tmp_path):
    client, calls = make(
        tmp_path, lambda r: httpx.Response(429, headers={"retry-after": "900"}, text="slow down")
    )
    with pytest.raises(RateLimited):
        client.forecast([1.0], [2.0], "a", HOURLY)
    rows = [json.loads(x) for x in (tmp_path / "ledger.jsonl").read_text().splitlines()]
    assert rows[-1]["blocked_until"] == pytest.approx(NOW.timestamp() + 900)

    # a brand new process honours it without any request
    client2, calls2 = make(tmp_path, ok, now=NOW + timedelta(minutes=10))
    with pytest.raises(RateLimitBlocked):
        client2.forecast([1.0], [2.0], "b", HOURLY)
    assert calls2 == []
    client3, calls3 = make(tmp_path, ok, now=NOW + timedelta(minutes=16))
    client3.forecast([1.0], [2.0], "b", HOURLY)
    assert len(calls3) == 1


def test_429_without_retry_after_blocks_for_an_hour(tmp_path):
    client, _ = make(tmp_path, lambda r: httpx.Response(429, text="no"))
    with pytest.raises(RateLimited):
        client.forecast([1.0], [2.0], "a", HOURLY)
    later, calls = make(tmp_path, ok, now=NOW + timedelta(minutes=59))
    with pytest.raises(RateLimitBlocked):
        later.forecast([1.0], [2.0], "b", HOURLY)
    after, calls = make(tmp_path, ok, now=NOW + timedelta(minutes=61))
    after.forecast([1.0], [2.0], "b", HOURLY)
    assert len(calls) == 1


def test_failed_5xx_attempts_are_counted(tmp_path):
    client, calls = make(tmp_path, lambda r: httpx.Response(503, text="down"))
    with pytest.raises(OpenMeteoError):
        client.forecast([1.0], [2.0], "a", HOURLY)
    rows = (tmp_path / "ledger.jsonl").read_text().splitlines()
    assert len(calls) == 2 and len(rows) == 2


def test_non_json_200_is_a_typed_error(tmp_path):
    client, _ = make(tmp_path, lambda r: httpx.Response(200, text="<html>maintenance</html>"))
    with pytest.raises(OpenMeteoError, match="not JSON"):
        client.forecast([1.0], [2.0], "a", HOURLY)


def test_garbage_lines_in_the_ledger_are_skipped(tmp_path):
    (tmp_path / "ledger.jsonl").write_text('not json\n{"ts": "x", "cost": 1}\n[1]\n')
    client, calls = make(tmp_path, ok)
    client.forecast([1.0], [2.0], "a", HOURLY)
    assert len(calls) == 1


def test_old_iso_timestamp_ledger_rows_are_read(tmp_path):
    write(tmp_path / "ledger.jsonl", {"ts": (NOW - timedelta(hours=1)).isoformat(), "cost": 7998})
    client, _ = make(tmp_path, ok, hourly_cap=9000)
    with pytest.raises(BudgetExceeded, match="daily cap"):
        client.forecast([1.0], [2.0], "a", HOURLY * 10)
