"""Synthetic forcing for the six worked examples of the model spec, and a small runner.

The forcing follows the spec's stories (section 6, "Six worked examples"). The numbers in the
spec are printed by ``python tests/snow/_examples.py`` and checked by ``test_examples.py``, so
document and code cannot drift apart.

Time: hour index h has the end stamp 2027-01-10 00:00 UTC + h hours; local time is UTC+1.
Index 104 is the 09:00 local snapshot of 2027-01-14.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from powder_atlas.physics import density, thermo
from powder_atlas.score.explain import ScoredCell, score_cell
from powder_atlas.snow.bandmet import BandMet, ResortMet
from powder_atlas.snow.model import BandRun, compute_sun, run_band
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import make_collector

LAT, LON = 45.45, 6.98
T0 = np.datetime64("2027-01-10T00", "h")


@dataclass
class Forcing:
    """Hourly band weather, given directly (output of spec section 3)."""

    n: int
    temp: np.ndarray
    rh: np.ndarray
    precip: np.ndarray
    wind: np.ndarray
    wdir: np.ndarray
    pres: np.ndarray
    sky: np.ndarray  # 1 - cloud fraction
    t0: np.datetime64 = T0
    lat: float = LAT

    @classmethod
    def constant(cls, n: int, *, temp=-5.0, rh=90.0, wind=3.0, wdir=300.0, pres=840.0, sky=0.0):
        full = lambda v: np.full(n, float(v))  # noqa: E731
        return cls(
            n, full(temp), full(rh), full(0.0), full(wind), full(wdir), full(pres), full(sky)
        )

    def over(self, lo: int, hi: int, **kw) -> Forcing:
        """Set fields on hours [lo, hi). Values are scalars or arrays of length hi - lo."""
        for k, v in kw.items():
            getattr(self, k)[lo:hi] = v
        return self


def build(f: Forcing, key: str = "mid", height_m: float = 1800.0, tmax_c=None):
    """Return (BandMet, ResortMet) for a forcing."""
    n = f.n
    time = f.t0 + np.arange(n)
    tw = thermo.wet_bulb_c(f.temp, f.rh, f.pres)
    fs = thermo.snow_fraction_wang(tw)
    tmax_k = (f.temp if tmax_c is None else tmax_c) + 273.15
    ens = density.rule_ensemble_density(f.temp, np.minimum(f.wind, 8.0), tmax_k)
    snow = f.precip * fs
    rain = f.precip * (1 - fs)
    valid = np.ones(n, dtype=bool)
    rsl = (f.precip >= 0.1) & (fs > 0.1) & (fs < 0.9)
    band = BandMet(
        key=key,
        height_m=height_m,
        valid=valid,
        temp_c=f.temp.copy(),
        rh_pct=f.rh.copy(),
        pressure_hpa=f.pres.copy(),
        wind_ms=f.wind.copy(),
        wind_dir_deg=f.wdir.copy(),
        wet_bulb_c=tw,
        snow_fraction=fs,
        jennings_p=thermo.snow_probability_jennings(f.temp, f.rh),
        precip_mm=f.precip.copy(),
        snow_mm=snow,
        rain_mm=rain,
        rho_new=np.mean(
            [ens["kuchera"], ens["hedstrom_pomeroy"], ens["crocus"]], axis=0
        ),  # M5: the mean
        rho_lo=ens["low"],
        rho_hi=ens["high"],
        rsl_hour=rsl,
    )
    # radiation generator of the spec (test only)
    mid = time.astype("datetime64[m]") - np.timedelta64(30, "m")
    from powder_atlas.physics import solar

    pos = solar.solar_position(mid, f.lat, LON)
    cz = np.maximum(0.0, np.cos(np.deg2rad(pos.zenith_deg)))
    sky = f.sky
    dni = np.where(cz > 0, sky * 750.0 * cz**0.4, 0.0)
    dhi = np.where(cz > 0, sky * 60.0 * cz**0.5 + (1 - sky) * 140.0 * cz**0.8, 0.0)
    ghi = dni * cz + dhi
    res = ResortMet(
        time_utc=time,
        valid=valid,
        cloud_frac=1.0 - sky,
        ghi_wm2=ghi,
        dni_wm2=dni,
        dhi_wm2=dhi,
        freezing_level_m=np.full(n, np.nan),
        bands={key: band},
        radiation_missing=np.zeros(n, dtype=bool),
        snow_depth_m=np.full(n, np.nan),
    )
    return band, res


def run(
    f: Forcing,
    snap_hours: list[int],
    params: ModelParams = DEFAULT_PARAMS,
    key: str = "mid",
    tmax_c=None,
) -> tuple[BandRun, ResortMet]:
    band, res = build(f, key=key, tmax_c=tmax_c)
    sun = compute_sun(res.time_utc, f.lat, LON, res, params)
    br = run_band(band, res, sun, snap_hours, params, collect=make_collector(params))
    return br, res


def scored(br: BandRun, h: int, band: str, params: ModelParams = DEFAULT_PARAMS):
    return {c.aspect: c for c in (score_cell(band, s, params) for s in br.snapshots[h])}


# ------------------------------------------------------------------------------ examples


def ex1(snow_hours=range(78, 96)) -> tuple[Forcing, int]:
    f = Forcing.constant(112, temp=-11.0, rh=95.0, wind=4.0, pres=780.0)
    for h in snow_hours:
        f.precip[h] = 1.5
    f.over(96, 112, sky=0.6)
    return f, 104


def _sunny_days(g: Forcing, peak_c: float, n: int) -> None:
    g.over(112, n, temp=-10.0, rh=55.0, wind=1.5, sky=0.0)
    for h in range(112, n):
        hl = (h + 1) % 24
        if 7 <= hl <= 17:
            g.temp[h] = -10.0 + (peak_c + 10.0) * math.sin(math.pi * (hl - 7) / 10.0)
            g.sky[h] = 0.95


def _storm_then_sun(peak_c: float, t0: str, lat: float) -> tuple[Forcing, int]:
    n = 160
    g = Forcing.constant(n, temp=-11.0, rh=95.0, wind=4.0, pres=780.0)
    g.t0 = np.datetime64(t0, "h")
    g.lat = lat
    for h in range(78, 96):
        g.precip[h] = 1.5
    g.over(96, 112, sky=0.6)
    _sunny_days(g, peak_c, n)
    return g, 152


def ex2() -> tuple[Forcing, int]:
    """Ex 1 storm, then two sunny days in MARCH (sun 20 degrees higher), afternoons to +5 C."""
    return _storm_then_sun(5.0, "2027-03-10T00", LAT)


def ex2b() -> tuple[Forcing, int]:
    """Ex 1 storm, then two clear days in DECEMBER at 43 N, afternoons to -3 C: no crust."""
    return _storm_then_sun(-3.0, "2026-12-10T00", 43.0)


def ex3() -> tuple[Forcing, int]:
    f = Forcing.constant(112, temp=-8.0, rh=95.0, wind=3.0, wdir=270.0, pres=800.0)
    f.over(81, 91, precip=2.0)
    f.over(91, 112, wind=10.5, sky=0.3)
    return f, 104


def ex4() -> tuple[Forcing, int]:
    f = Forcing.constant(112, temp=-6.0, rh=90.0, wind=3.0, wdir=300.0, pres=840.0)
    f.over(15, 35, precip=1.2)
    f.over(81, 89, precip=2.0, temp=2.0, rh=96.0, wdir=200.0)
    f.over(89, 92, temp=-5.0)
    f.over(92, 100, precip=0.5, temp=-6.0)
    return f, 104


def ex5() -> tuple[Forcing, int]:
    f = Forcing.constant(112, temp=-0.5, rh=95.0, wind=5.0, pres=800.0)
    f.over(75, 99, precip=1.2, temp=np.linspace(-14.4, -0.5, 24))
    return f, 104


def ex6() -> tuple[Forcing, int]:
    n = 208
    f = Forcing.constant(n, temp=-9.0, rh=90.0, wind=3.0, wdir=300.0, pres=840.0)
    f.over(76, 101, precip=1.0)
    for h in range(101, n):
        hl = (h + 1) % 24
        f.temp[h] = -9.0 if 8 <= hl <= 16 else -12.0
        f.sky[h] = 0.9 if 8 <= hl <= 16 else 0.0
        f.wind[h] = 2.0
        f.rh[h] = 70.0
    return f, 200


EXAMPLES: dict[int, tuple[Callable[[], tuple[Forcing, int]], str]] = {
    1: (ex1, "top"),
    2: (ex2, "top"),
    3: (ex3, "top"),
    4: (ex4, "mid"),
    5: (ex5, "top"),
    6: (ex6, "mid"),
    7: (ex2b, "top"),  # "Ex 2b"
}


def run_example(k: int, params: ModelParams = DEFAULT_PARAMS) -> dict[str, ScoredCell]:
    make, band = EXAMPLES[k]
    f, snap = make()
    br, _ = run(f, [snap], params, key=band)
    return scored(br, snap, band, params)


def describe(c: ScoredCell) -> str:
    s = c.snap
    comp = " ".join(f"{k}={v:.3f}" for k, v in c.comp.as_dict().items())
    rho = "-" if s.surface_density_kg_m3 is None else f"{s.surface_density_kg_m3:.1f}"
    return (
        f"{c.band} {c.aspect}: score={c.score} class={c.cls} d={s.powder_depth_cm:.1f}cm "
        f"rho_s={rho} w10={s.w10:.3f} sun={s.sun_mj:.2f} E24={s.eroded24_mm:.1f} "
        f"under={s.under} Pk={s.pk_cm if s.pk_cm is None else round(s.pk_cm, 1)} "
        f"r={s.r:.3f} G={s.g:.3f} lay={s.layering}\n   {comp}\n   flags={c.flags}\n"
        f"   why={' '.join(c.why)}"
    )


if __name__ == "__main__":
    for k, aspects in {
        1: ["N"],
        2: ["N", "S"],
        3: ["W", "E", "N"],
        4: ["N"],
        5: ["N"],
        6: ["N"],
        7: ["N", "S"],
    }.items():
        res = run_example(k)
        print(f"--- Ex {k}")
        for a in aspects:
            print(describe(res[a]))
