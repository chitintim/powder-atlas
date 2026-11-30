"""Stage 2 metrics, grouped splitters and the paired bootstrap, on hand-made data."""

import numpy as np
import pytest

pd = pytest.importorskip("pandas")

from powder_atlas.ml import evalkit as ek  # noqa: E402


def test_metrics_hand_checked():
    y = np.array([100.0, 50.0, 200.0])
    p = np.array([110.0, 40.0, 150.0])
    assert ek.mae(y, p) == pytest.approx((10 + 10 + 50) / 3)
    assert ek.bias(y, p) == pytest.approx((10 - 10 - 50) / 3)
    # SLR = 1000/rho: |10-9.0909|, |20-25|, |5-6.6667|
    assert ek.mae_slr(y, p) == pytest.approx(
        (abs(10 - 1000 / 110) + abs(20 - 25) + abs(5 - 1000 / 150)) / 3
    )
    assert ek.r2_log(y, y) == pytest.approx(1.0)
    assert ek.r2_log(y, np.full(3, np.exp(np.log(y).mean()))) == pytest.approx(0.0, abs=1e-12)


def test_pinball_and_coverage():
    y = np.array([1.0, 2.0, 3.0, 4.0])
    # tau=0.9, prediction 2.5: errors 1->-1.5 (under: 0.1*1.5), 2->-0.5, 3->+0.5 (0.9*0.5), 4->+1.5
    expected = (0.15 + 0.05 + 0.45 + 1.35) / 4
    assert ek.pinball(y, np.full(4, 2.5), 0.9) == pytest.approx(expected)
    assert ek.coverage(y, np.full(4, 1.5), np.full(4, 3.5)) == pytest.approx(0.5)


def test_mean_se():
    m, se = ek.mean_se([1.0, 3.0, 5.0])
    assert m == pytest.approx(3.0) and se == pytest.approx(2.0 / np.sqrt(3))
    assert np.isnan(ek.mean_se([4.0])[1])


def _frame():
    rows = []
    for st in "ABCDEFG":
        for season in ("2018-19", "2019-20", "2020-21", "2026-27"):
            rows += [{"station_id": st, "season": season}] * (3 if st < "D" else 2)
    return pd.DataFrame(rows)


def test_season_folds_never_leak_a_season():
    df = _frame()
    folds = ek.season_folds(df, {"2026-27": "2020-21"})
    assert [f[0] for f in folds] == ["2018-19", "2019-20", "2020-21"]
    for name, tr, te in folds:
        assert set(tr).isdisjoint(te) and len(tr) + len(te) == len(df)
        merged = df["season"].replace({"2026-27": "2020-21"})
        assert (merged.iloc[te] == name).all() and (merged.iloc[tr] != name).all()


def test_station_folds_never_leak_a_station_and_are_deterministic():
    df = _frame()
    f1, f2 = ek.station_folds(df, 3, seed=1), ek.station_folds(df, 3, seed=1)
    seen = set()
    for (_, tr, te), (_, _tr2, te2) in zip(f1, f2, strict=True):
        assert np.array_equal(te, te2)
        assert set(df["station_id"].iloc[tr]).isdisjoint(df["station_id"].iloc[te])
        assert seen.isdisjoint(te)
        seen |= set(te)
    assert seen == set(range(len(df)))  # every row is tested exactly once


def test_paired_bootstrap_detects_known_improvement():
    rng = np.random.default_rng(0)
    base = rng.uniform(10, 30, 600)
    blocks = np.repeat(np.arange(30), 20)
    pt, lo, hi = ek.paired_block_bootstrap(base * 0.5, base, blocks, n_boot=300, seed=1)
    assert pt == pytest.approx(0.5) and lo == pytest.approx(0.5) and hi == pytest.approx(0.5)
    pt, lo, hi = ek.paired_block_bootstrap(base, base, blocks, n_boot=300)
    assert pt == 0.0 and lo == 0.0 and hi == 0.0


def test_binned_labels():
    b = ek.binned([60, 70, 109.9, 110, 200], ek.BIN_EDGES, ek.BIN_LABELS).astype(str).tolist()
    assert b == ["<70", "70-110", "70-110", "110-150", ">150"]
