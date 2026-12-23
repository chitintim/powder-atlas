"""Why a run has no fresh data, and when that fails the run."""

import importlib.util
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from powder_atlas import pipeline
from powder_atlas.fetch.openmeteo import BudgetExceeded, OpenMeteoError, RateLimited

_SPEC = importlib.util.spec_from_file_location(
    "run_status", Path(__file__).resolve().parents[2] / "scripts" / "run_status.py"
)
rs = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(rs)

NOW = datetime(2026, 1, 3, 12, 0, tzinfo=UTC)


def _pipeline(monkeypatch, capsys, stopped) -> tuple[int, str]:
    """The real entry point, with the fetching replaced by its outcome."""
    outcome = pipeline.PipelineOutcome(errors={"x": "not fetched"}, stopped=stopped)
    monkeypatch.setattr(pipeline, "run_pipeline", lambda *a, **k: outcome)
    monkeypatch.setattr(pipeline, "summarize", lambda out: [])
    monkeypatch.setattr(pipeline, "_after_run", lambda *a: None)
    code = pipeline.main([])
    captured = capsys.readouterr()
    return code, captured.out + captured.err


def test_the_pipeline_s_429_is_read_as_blocked(monkeypatch, capsys):
    stop = RateLimited("Open-Meteo answered HTTP 429 (rate limit). Stopping; retry-after='30100'")
    assert rs.classify(*_pipeline(monkeypatch, capsys, stop)) == "blocked"


@pytest.mark.parametrize("stop", [None, BudgetExceeded("daily cap"), OpenMeteoError("HTTP 400")])
def test_other_pipeline_failures_are_errors(monkeypatch, capsys, stop):
    assert rs.classify(*_pipeline(monkeypatch, capsys, stop)) == "error"


def test_a_crash_is_an_error_and_exit_zero_is_ok():
    assert rs.classify(1, "Traceback (most recent call last):\nKeyError: 'HTTP 429'") == "error"
    assert rs.classify(2, "usage: error: unrecognized arguments") == "error"
    assert rs.classify(0, "") == "ok"


def _env(*attempts: str, age_h: float | None = None) -> dict[str, str]:
    env = {}
    for n, reason in enumerate(attempts, 1):
        env[f"ATTEMPT_{n}_RESULT"] = "skipped" if reason == "-" else "success"
        env[f"ATTEMPT_{n}_REASON"] = "" if reason == "-" else reason
        env[f"ATTEMPT_{n}_AVALANCHE"] = "" if reason == "-" else "success"
    if age_h is not None:
        env["FALLBACK_AVALANCHE"] = "success"
        env["FALLBACK_GENERATED_AT"] = f"{NOW - timedelta(hours=age_h):%Y-%m-%dT%H:%M:%SZ}"
    return env


@pytest.mark.parametrize(
    ("env", "failed", "warned"),
    [
        (_env("ok", "-", "-"), False, False),
        (_env("blocked", "ok", "-"), False, True),
        (_env("blocked", "blocked", "blocked", age_h=8), False, True),
        (_env("blocked", "blocked", "blocked", age_h=40), True, True),
        (_env("error", "ok", "-"), True, False),
        (_env("error", "error", "error", age_h=8), True, True),
        (_env("blocked", "error", "ok"), True, True),
        (_env("", "ok", "-"), True, False),  # a job that ended before saying why
    ],
)
def test_verdict(env, failed, warned):
    failures, warnings = rs.verdict(env, NOW)
    assert (bool(failures), bool(warnings)) == (failed, warned)


def test_bulletins_missing_from_the_supplying_attempt_fail_the_run():
    env = _env("blocked", "ok", "-")
    env["ATTEMPT_2_AVALANCHE"] = "failure"
    assert rs.verdict(env, NOW)[0] == [rs.NO_AVALANCHE]
    # A refused attempt's bulletins were not published, so they do not count.
    env = _env("blocked", "ok", "-")
    env["ATTEMPT_1_AVALANCHE"] = "failure"
    assert rs.verdict(env, NOW)[0] == []


def test_bulletins_missing_from_the_fallback_fail_the_run():
    env = _env("blocked", "blocked", "blocked", age_h=8)
    env["FALLBACK_AVALANCHE"] = "failure"
    assert rs.verdict(env, NOW)[0] == [rs.NO_AVALANCHE]
