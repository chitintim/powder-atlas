# ruff: noqa: E501
"""First observation check. Run: ``uv run --group ml python -m powder_atlas.evaluation.first_check``

Reads only caches (SNOTEL, BRA and AMeDAS responses under data/cache/evaluation, forecasts under
data/cache/forecast/blended). With ``--fetch`` it may make missing requests (budget 60 in total,
tracked in data/cache/evaluation/requests.jsonl). Never calls Open-Meteo. Writes
``results.json`` and ``tables.md`` next to the cache, and figures to docs/evaluation/figures.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

from . import bra_obs, france, japan, snotel, stats, utah
from .http import CACHE_DIR, requests_used

FIG_DIR = Path(__file__).resolve().parents[3] / "docs" / "evaluation" / "figures"
BLUE, ORANGE, GREY = "#2a6fb0", "#d9822b", "#8a8a8a"


def f(x, nd=1) -> str:
    return "n/a" if x is None or not np.isfinite(x) else f"{x:.{nd}f}"


def rat(a, b, nd=2) -> str:
    r = stats.ratio(a, b, min_obs=1.0)
    return "n/a" if not np.isfinite(r) else f"{r:.{nd}f}"


def table(header: list[str], rows: list[list[str]]) -> str:
    out = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    out += ["| " + " | ".join(r) + " |" for r in rows]
    return "\n".join(out)


# ------------------------------------------------------------------------------------ Utah
def utah_tables(results) -> str:
    md = []
    rows = []
    for r in results:
        for name, t in r.temp.items():
            rows.append(
                [
                    r.name,
                    f"{r.station_elev_m:.0f}",
                    name,
                    f(t["bias"]),
                    f(t["mae"]),
                    str(t["n_nz"]),
                    f(t["bias_nz"]),
                    f(100 * t["share_over_2k_nz"], 0),
                ]
            )
    md.append("U1 temperature, hourly, 20 Nov 08Z to 30 Nov 08Z (model minus obs, K)\n")
    md.append(
        table(
            [
                "station",
                "elev m",
                "model variant",
                "bias",
                "MAE",
                "n obs within 3 K of 0",
                "bias there",
                "% over 2 K there",
            ],
            rows,
        )
    )
    rows = [
        [
            r.name,
            f"{r.station_elev_m:.0f}",
            r.resort,
            f"{r.cell_elev_m:.0f}",
            f"{r.band} {r.band_elev_m:.0f}",
            f"{r.band_minus_station_m:+.0f}",
            f"{r.station_elev_m - r.cell_elev_m:+.0f}",
            "yes" if r.interpolated else "no",
        ]
        for r in results
    ]
    md.append("\nU0 geometry\n")
    md.append(
        table(
            [
                "station",
                "elev m",
                "forecast",
                "HRRR cell m",
                "nearest band",
                "band minus station m",
                "station minus cell m",
                "interpolated",
            ],
            rows,
        )
    )
    rows = []
    for r in results:
        t = r.totals
        v = "nearest band"
        rows.append(
            [
                r.name,
                f(t["obs_prec_mm"]),
                f(t[f"{v}|prec_mm"]),
                rat(t[f"{v}|prec_mm"], t["obs_prec_mm"]),
                f(t["obs_swe_pos_mm"]),
                f(t[f"{v}|snow_mm"]),
                rat(t[f"{v}|snow_mm"], t["obs_swe_pos_mm"]),
                f(t["obs_hs_pos_cm"]),
                f(t[f"{v}|depth_cm"]),
                rat(t[f"{v}|depth_cm"], t["obs_hs_pos_cm"]),
                f(t["obs_hs_net_cm"]),
            ]
        )
    md.append("\nU2 ten-day totals (nearest band; obs positive daily changes)\n")
    md.append(
        table(
            [
                "station",
                "PREC obs mm",
                "model P mm",
                "ratio",
                "dSWE+ obs mm",
                "model snow mm",
                "ratio",
                "dHS+ obs cm",
                "model depth cm",
                "ratio",
                "net dHS obs cm",
            ],
            rows,
        )
    )
    rows = []
    for r in results:
        s = r.model_precip_by_source
        rows.append(
            [
                r.name,
                f(r.totals["obs_prec_mm"]),
                f(s.get("gfs_hrrr")),
                f(s.get("gfs_global")),
                f(s.get("ecmwf_ifs025")),
            ]
        )
    md.append("\nU2b ten-day precipitation by source model at the cell (mm)\n")
    md.append(table(["station", "obs PREC", "HRRR (used)", "GFS global", "IFS 0.25"], rows))
    for r in results:
        rows = [
            [
                d["day"][5:],
                f(d["obs_t_mean"]),
                f(d["mod_t_mean"]),
                f(d["obs_prec_mm"]),
                f(d["mod_prec_mm"]),
                f(d["obs_swe_mm"]),
                f(d["mod_snow_mm"]),
                f(d["obs_hs_cm"]),
                f(d["mod_depth_cm"]),
            ]
            for d in r.daily
        ]
        md.append(f"\nU3 daily, {r.name} (SNOTEL day = 00-24 h at UTC-8; mm, cm)\n")
        md.append(
            table(
                [
                    "day",
                    "T obs",
                    "T mod",
                    "dPREC obs",
                    "P mod",
                    "dSWE obs",
                    "snow mod",
                    "dHS obs",
                    "depth mod",
                ],
                rows,
            )
        )
    rows = []
    for r in results:
        for d in r.density_days:
            rows.append(
                [
                    r.name,
                    d["day"][5:],
                    f(d["obs_swe_mm"]),
                    f(d["obs_hs_cm"]),
                    f(d["obs_density"], 0),
                    f(d["rule_density"], 0),
                    f(d["mod_snow_mm"]),
                ]
            )
    md.append("\nU4 days with dSWE >= 5 mm and dHS >= 5 cm: bulk density obs vs rule (kg/m3)\n")
    md.append(
        table(
            ["station", "day", "dSWE mm", "dHS cm", "obs density", "rule density", "model snow mm"],
            rows,
        )
    )
    return "\n".join(md)


# ---------------------------------------------------------------------------------- France
def france_tables(res, bulls) -> tuple[str, dict]:
    md = []
    days = france.days_range()
    header = ["day"] + list(france.MASSIF_RESORTS)
    rows = []
    merged = {m: bra_obs.merge_latest(b) for m, b in bulls.items()}
    for d in days:
        row = [d.strftime("%d %b")]
        for m, rs in res.items():
            r = merged[m].get(d)
            bra = f"{r[0].min_cm:.0f}-{r[0].max_cm:.0f}" if r else "n/a"
            vals = [x.daily_band.get(d, np.nan) for x in rs]
            lo, hi = np.nanmin(vals), np.nanmax(vals)
            row.append(
                f"{bra} / {lo:.0f}"
                if len(vals) == 1 or round(lo) == round(hi)
                else f"{bra} / {lo:.0f}-{hi:.0f}"
            )
        rows.append(row)
    md.append(
        "F1 new snow, cm per BRA day: bulletin range / model at nearest band (range over the massif's resorts)\n"
    )
    md.append(table(header, rows))
    rows, pts = [], []
    for m, rs in res.items():
        for x in rs:
            ds = [d for d in days if d in merged[m]]
            lo = sum(merged[m][d][0].min_cm for d in ds)
            hi = sum(merged[m][d][0].max_cm for d in ds)
            mid = 0.5 * (lo + hi)
            tb = sum(x.daily_band[d] for d in ds)
            tr = sum(x.daily_ref[d] for d in ds)
            tbb = sum(x.daily_band_alt[d] for d in ds if d in x.daily_band_alt)
            sum(1 for d in ds if d in x.daily_band_alt)
            ins = sum(
                stats.inside_range(
                    x.daily_band[d], merged[m][d][0].min_cm, merged[m][d][0].max_cm, 1.0
                )
                for d in ds
            )
            insr = sum(
                stats.inside_range(
                    x.daily_ref[d], merged[m][d][0].min_cm, merged[m][d][0].max_cm, 1.0
                )
                for d in ds
            )
            rows.append(
                [
                    x.resort,
                    m,
                    f"{x.band} {x.band_elev_m:.0f}",
                    f"{x.band_elev_m - x.ref_alt_m:+.0f}",
                    f"{lo:.0f}-{hi:.0f}",
                    f(tb, 0),
                    rat(tb, mid),
                    f(tr, 0),
                    rat(tr, mid),
                    f"{ins}/{len(ds)}",
                    f"{insr}/{len(ds)}",
                ]
            )
            for d in ds:
                pts.append(
                    {
                        "massif": m,
                        "resort": x.resort,
                        "day": str(d),
                        "bra_lo": merged[m][d][0].min_cm,
                        "bra_hi": merged[m][d][0].max_cm,
                        "band": x.daily_band[d],
                        "ref": x.daily_ref[d],
                    }
                )
    md.append(
        "\nF2 totals 21-29 Nov per resort (cm); ratio = model / bulletin midpoint sum; within = days inside the range +-1 cm\n"
    )
    md.append(
        table(
            [
                "resort",
                "massif",
                "nearest band m",
                "band minus 1800 m",
                "bulletin sum min-max",
                "model band",
                "ratio",
                "model at 1800 m",
                "ratio",
                "days within (band)",
                "days within (1800 m)",
            ],
            rows,
        )
    )
    # massif-level totals: mean over resorts
    rows = []
    for m, rs in res.items():
        ds = [d for d in days if d in merged[m]]
        mid = 0.5 * sum(merged[m][d][0].min_cm + merged[m][d][0].max_cm for d in ds)
        tb = np.mean([sum(x.daily_band[d] for d in ds) for x in rs])
        tr = np.mean([sum(x.daily_ref[d] for d in ds) for x in rs])
        tbb = np.mean([sum(x.daily_band_alt[d] for d in ds if d in x.daily_band_alt) for x in rs])
        mid_b = 0.5 * sum(
            merged[m][d][0].min_cm + merged[m][d][0].max_cm for d in ds if d in rs[0].daily_band_alt
        )
        rows.append(
            [
                m,
                str(len(rs)),
                f(mid, 0),
                f(tb, 0),
                rat(tb, mid),
                f(tr, 0),
                rat(tr, mid),
                rat(tbb, mid_b),
            ]
        )
    md.append(
        "\nF2b per massif, resort mean (cm); last column: ratio with the alternative day alignment, nearest band\n"
    )
    md.append(
        table(
            [
                "massif",
                "resorts",
                "bulletin midpoint sum",
                "model band mean",
                "ratio",
                "model 1800 m mean",
                "ratio",
                "ratio, alignment B",
            ],
            rows,
        )
    )
    rows = []
    for m, rs in res.items():
        for x in rs:
            a, c = france.fl_stats(x.fl_pairs, True), france.fl_stats(x.fl_pairs, False)
            ncl = sum(p[3] for p in x.fl_pairs)
            contra = sum(1 for _t, b, md_, cl in x.fl_pairs if cl and b > md_ + 300)
            rows.append(
                [
                    x.resort,
                    m,
                    str(a.n),
                    f(a.bias, 0),
                    f(a.mae, 0),
                    str(ncl),
                    str(contra),
                    str(c.n),
                    f(c.bias, 0),
                    f(c.mae, 0),
                ]
            )
    md.append(
        "\nF3 freezing level, 6-hourly bulletin ISO0 vs model derived (m; model minus bulletin)\n"
    )
    md.append(
        table(
            [
                "resort",
                "massif",
                "n",
                "bias",
                "MAE",
                "n model at ground (clamped)",
                "of which bulletin > 300 m higher",
                "n real crossing",
                "bias there",
                "MAE there",
            ],
            rows,
        )
    )
    rev = [(m, d, a, b) for m, bl in bulls.items() for d, a, b in bra_obs.revisions(bl)]
    md.append(
        "\nF4 bulletin revisions of past days between issues: "
        + (", ".join(f"{m} {d} {a}->{b}" for m, d, a, b in rev) or "none")
    )
    return "\n".join(md), {"points": pts}


def japan_tables(js) -> str:
    md = []
    rows = []
    for s in js:
        t, h = s.temp["nearest band"], s.temp["code at station height"]
        rows.append(
            [
                s.name,
                f"{s.elev_m:.0f}",
                s.resort,
                f"{s.band} {s.band_elev_m:.0f}",
                f"{s.band_elev_m - s.elev_m:+.0f}",
                f(t.bias),
                f(t.mae),
                f(h.bias),
                f(h.mae),
                f(s.totals["obs_snow24"], 0),
                f(s.totals["mod_depth"], 0),
                f(s.totals["obs_p24"], 0),
                f(s.totals["mod_p"], 0),
            ]
        )
    md.append("J1 Japan, 9 snapshots 09:00 JST 22-30 Nov (K, cm, mm)\n")
    md.append(
        table(
            [
                "station",
                "elev m",
                "resort",
                "band",
                "band minus station m",
                "T bias band",
                "MAE",
                "T bias station-height",
                "MAE",
                "obs snow24h sum",
                "model fresh depth sum",
                "obs precip24h sum",
                "model P sum",
            ],
            rows,
        )
    )
    for s in js:
        rows = [
            [
                r["day"][5:],
                f(r["obs_temp"]),
                f(r["mod_temp"]),
                f(r["obs_snow24_cm"], 0),
                f(r["mod_depth_cm"]),
                f(r["obs_depth_cm"], 0),
                f(r["obs_p24_mm"]),
                f(r["mod_p_mm"]),
                f(r["mod_snow_mm"]),
            ]
            for r in s.rows
        ]
        md.append(f"\nJ2 daily, {s.name}\n")
        md.append(
            table(
                [
                    "day",
                    "T obs",
                    "T mod",
                    "snow24h obs",
                    "fresh depth mod",
                    "depth obs",
                    "precip24h obs",
                    "P mod",
                    "snow mod mm",
                ],
                rows,
            )
        )
    return "\n".join(md)


# ---------------------------------------------------------------------------------- figures
def figures(u_results, fr_points, fl_res) -> list[str]:
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("matplotlib missing: figures skipped (use --group ml)")
        return []
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    out = []
    plt.rcParams.update({"font.size": 8, "axes.spines.top": False, "axes.spines.right": False})
    # Utah: two stations, temperature and cumulative precipitation
    fig, ax = plt.subplots(2, 2, figsize=(8, 4.6), sharex="col")
    from . import modelside
    from . import snotel as sn

    sers = {
        s.station.triplet: s
        for s in sn.load(list(utah.PAIRS), "2026-11-19", "2026-11-30", offline=True)
    }
    for j, r in enumerate([x for x in u_results if x.name in ("Snowbird", "Atwater")]):
        ser = sers[r.triplet]
        fc = modelside.load_forecast(r.resort)
        sel = (fc.time_utc > utah.START) & (fc.time_utc <= utah.END)
        t = fc.time_utc[sel].astype("datetime64[m]").astype(object)
        obs_t = utah._obs_on_forecast_axis(ser, fc.time_utc, ser.temp_c)[sel]
        ax[0, j].plot(t, obs_t, color=BLUE, lw=1, label="SNOTEL")
        ax[0, j].plot(
            t,
            r.variants["nearest band"].temp_c[sel],
            color=ORANGE,
            lw=1,
            label="model, nearest band",
        )
        ax[0, j].axhline(0, color=GREY, lw=0.5)
        ax[0, j].set_title(f"{r.name} {r.station_elev_m:.0f} m: air temperature (C)")
        pr = utah._obs_on_forecast_axis(ser, fc.time_utc, ser.prec_mm)
        base = pr[np.nonzero(fc.time_utc == utah.START)[0][0]]
        ax[1, j].plot(t, pr[sel] - base, color=BLUE, lw=1, label="SNOTEL PREC")
        ax[1, j].plot(
            t,
            np.cumsum(r.variants["nearest band"].precip_mm[sel]),
            color=ORANGE,
            lw=1,
            label="model precipitation",
        )
        for m, c in (("gfs_global", GREY),):
            ax[1, j].plot(
                t,
                np.cumsum(np.nan_to_num(fc.precip_by_model_mm[m][sel])),
                color=c,
                lw=0.8,
                ls="--",
                label="GFS global (not used)",
            )
        ax[1, j].set_title("cumulative precipitation (mm)")
        ax[1, j].tick_params(axis="x", labelrotation=30)
    ax[0, 0].legend(frameon=False, fontsize=7)
    ax[1, 0].legend(frameon=False, fontsize=7)
    fig.tight_layout()
    p = FIG_DIR / "02_utah_temperature_precip.png"
    fig.savefig(p, dpi=100)
    plt.close(fig)
    out.append(str(p))
    # France: model vs bulletin
    fig, ax = plt.subplots(1, 2, figsize=(8, 3.6))
    for k, (key, title) in enumerate((("band", "nearest band"), ("ref", "same code at 1800 m"))):
        for pt in fr_points:
            mid = 0.5 * (pt["bra_lo"] + pt["bra_hi"])
            ax[k].errorbar(
                mid,
                pt[key],
                xerr=0.5 * (pt["bra_hi"] - pt["bra_lo"]),
                fmt="o",
                ms=3,
                color=BLUE,
                ecolor=GREY,
                elinewidth=0.6,
                alpha=0.7,
            )
        mx = 90
        ax[k].plot([0, mx], [0, mx], color=GREY, lw=0.6)
        ax[k].set_xlabel("bulletin new snow, midpoint and range (cm/24 h)")
        ax[k].set_ylabel("model new snow (cm/24 h)")
        ax[k].set_title(f"French Alps, {title}")
    fig.tight_layout()
    p = FIG_DIR / "02_france_new_snow.png"
    fig.savefig(p, dpi=100)
    plt.close(fig)
    out.append(str(p))
    # France freezing level
    fig, ax = plt.subplots(figsize=(4.2, 3.6))
    for x in fl_res:
        for _t, b, m, cl in x.fl_pairs:
            ax.plot(b, m, "o", ms=2.5, color=ORANGE if cl else BLUE, alpha=0.6)
    ax.plot([500, 3800], [500, 3800], color=GREY, lw=0.6)
    ax.plot([], [], "o", color=BLUE, label="model crossing found")
    ax.plot([], [], "o", color=ORANGE, label="model: column all below 0 C")
    ax.legend(frameon=False, fontsize=7)
    ax.set_xlabel("bulletin ISO0 (m)")
    ax.set_ylabel("model freezing level (m)")
    fig.tight_layout()
    p = FIG_DIR / "02_france_freezing_level.png"
    fig.savefig(p, dpi=100)
    plt.close(fig)
    out.append(str(p))
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fetch", action="store_true", help="allow missing requests (budget 60)")
    args = ap.parse_args(argv)
    off = not args.fetch
    sers = snotel.load(list(utah.PAIRS), "2026-11-19", "2026-11-30", offline=off)
    u = [utah.evaluate(s) for s in sers]
    fr, bulls = france.evaluate_all()
    js = japan.evaluate(offline=off)
    ftab, fextra = france_tables(fr, bulls)
    text = "\n".join([utah_tables(u), "\n", ftab, "\n", japan_tables(js)])
    (CACHE_DIR / "tables.md").write_text(text)
    figs = figures(u, fextra["points"], [x for rs in fr.values() for x in rs])
    (CACHE_DIR / "results.json").write_text(
        json.dumps(
            {
                "utah": [
                    {
                        "name": r.name,
                        "temp": r.temp,
                        "totals": r.totals,
                        "daily": r.daily,
                        "density": r.density_days,
                    }
                    for r in u
                ],
                "france_points": fextra["points"],
            },
            indent=1,
            default=float,
        )
    )
    print(text)
    print("\nfigures:", figs, "| live requests used so far:", requests_used())
    return 0


if __name__ == "__main__":
    sys.exit(main())
