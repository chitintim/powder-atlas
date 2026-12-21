# Utah precipitation: why the blend is dry on storm days, and one narrow fix
Date: 2026-12-21. Status: diagnosis done; one rule adopted for the Utah plan only (default for every other plan unchanged).
Re-run: `uv run python -m powder_atlas.evaluation.precip_blend_study` (offline; `--probe` repeats the nine small API calls).

## 1. The miss

At Alta and Snowbird the blend takes precipitation from HRRR first (`fetch/blend.py`). On the days with a gauge rise of 5 mm or more
(13 station-days, 11 to 15 Dec) the blend gave 46.8 mm against 124.5 mm at the four SNOTEL stations: ratio 0.38. HRRR gave exactly 0.0 mm on
13 and 14 Dec (and on 28 Nov in the first check) while gauges rose 5 to 23 mm and GFS and IFS had some precipitation (note 06, section 10).

Data limits. The 30 Nov forecast cache was overwritten, so the 28 Nov numbers below are the same API's past hours RE-FETCHED on 21 Dec for
20 to 29 Nov; they are not the 30 Nov cache. They are marked "re-fetched". Two December storms at two neighbouring resorts are thin evidence.

## 2. Probes (9 calls, 18 weighted of the 40 allowed; all through the project client and ledger)

Alta and Snowbird points, precipitation variables only: Forecast API for `gfs_hrrr`, `gfs_global`, `ecmwf_ifs025`, `gfs_seamless` (10 past days);
Historical Forecast API for `gfs_hrrr`; Previous Runs API for `gfs_hrrr` (`precipitation_previous_day1` = HRRR's own forecast made 24 h before); and
32 past days of HRRR (with day 1), GFS and IFS for the November days.

## 3. Diagnosis

Daily precipitation, SNOTEL day (08Z to 08Z), mm. Gauge = station rise. HRRR "past" = what the blend uses. "Day 1" = HRRR's own 24 h forecast.
Cells: HRRR 2929 m (Alta) and 3044 m (Snowbird); GFS 2508 m; IFS 2249 m.

| day | gauge Snowbird / Atwater / Brighton / Mill-D | HRRR past Alta / Snowbird cell | HRRR day 1 Alta / Snowbird | GFS | IFS |
|---|---|---|---|---|---|
| 11 Dec | 2.5 / 7.6 / 2.5 / 7.6 | 4.9 / 3.7 | 1.5 / 2.3 | 9.0 | 4.3 |
| 12 Dec | 15.2 / 25.4 / 2.5 / 10.2 | 3.6 / 4.4 | 13.5 / 15.3 | 7.1 | 6.0 |
| 13 Dec | 2.5 / 2.5 / 2.5 / 5.1 | **0.0 / 0.0** | 1.6 / 2.3 | 2.4 | 1.7 |
| 14 Dec | 12.7 / 10.2 / 5.1 / 5.1 | **0.0 / 0.0** | 3.6 / 4.7 | 4.4 | 1.6 |
| 15 Dec | 7.6 / 7.6 / 5.1 / 2.5 | 7.6 / 10.2 | **0.0 / 0.0** | 9.4 | 4.0 |
| 20 Nov (re-fetched) | 27.9 / 17.8 / 27.9 / 7.6 | 21.4 / 24.5 | 12.5 / 17.1 | 14.2 | 7.6 |
| 28 Nov (re-fetched) | 20.3 / 22.9 / 17.8 / 7.6 | **0.8 / 0.0** | 23.0 / 27.8 | 6.2 | 5.4 |

Hours. HRRR is exactly 0.0 while GFS and IFS both exceed 0.2 mm in 13 of 247 past hours at Alta and 15 of 247 at Snowbird (5 to 6 percent),
and in 2 of the 42 forecast hours that HRRR covers at each (4.8 percent): no clear past-versus-forecast difference, but the forecast sample is tiny.
Among them is one run of 55 consecutive zero hours (13 Dec 01Z to 15 Dec 07Z) in which GFS gave 9.8 mm and IFS 4.6 mm.

What the probes rule out:
- **Not our client or the Forecast endpoint.** The Historical Forecast API returns the same past values (4.9, 3.6, 0.0, 0.0, 7.6 mm per day at the Alta cell), `gfs_seamless` equals HRRR, and a fresh fetch 20 minutes after the cached one repeats the zeros.
- **Not a variable or unit problem.** `rain`, `showers` and `snowfall` are also 0.0 on those days; on wet days HRRR past matches the gauges (20 Nov 21 to 25 mm against 18 to 28; 15 Dec 7.6 to 10.2 against 2.5 to 7.6).
- **Not cell selection.** Both HRRR cells (two heights) are zero on 13 and 14 Dec, and the same cell's own 24 h forecast has precipitation.

What it points to: the stitched short-lead series. HRRR's own day-1 forecast has 1.6 to 4.7 mm on 13 and 14 Dec where the past series has 0.0, and 23 to 28 mm on 28 Nov where the past series
has 0 to 0.8. But the two series also disagree the other way (15 Dec: past 7.6 to 10.2, day 1 0.0, gauges 2.5 to 7.6). So neither is reliable alone.
**Most likely cause: a short-lead precipitation gap in HRRR's stitched "past" series at these mountain cells, which the blend then trusts.** Whether it comes from how Open-Meteo assembles past hours
(first hours of each hourly run) or from HRRR's own spin-up in the first hours after initialisation is **unverified**: I could not see which lead hours Open-Meteo uses. It is not a units, accumulation
(15-minute or hour-0) or cell-selection problem on this evidence.

## 4. Same comparison in France and Japan (primary model against IFS, complete local days, cached 21 Dec blend)

| region | past resort-days | primary / IFS total, past | median day ratio (IFS >= 1 mm) | primary exactly 0 when IFS >= 1 mm | same, IFS >= 3 mm | forecast days: ratio |
|---|---|---|---|---|---|---|
| Utah, HRRR (2 resorts) | 18 | 0.98 | 0.74 | 4 of 10 | 0 of 6 | 1.8 (4 days) |
| French Alps, AROME (16) | 160 | 0.93 | 0.59 | 15 of 89 | 1 of 68 | 1.42 (32 days) |
| Japan, MSM (18) | 162 | 1.11 | 1.01 | 3 of 107 | 0 of 74 | 1.40 (54 days) |

AROME is drier than IFS on the typical wet day (median 0.59) and has 15 zero days against a light IFS signal (1.0 to 2.4 mm), on five dates (12, 13, 14, 17, 18 Dec), but only one zero day when IFS is 3 mm or more.
That looks like a high-resolution model keeping a drizzle that a 25 km model smears, not the Utah pattern (zero on 13 and 14 Dec while GFS had 2.4 and 4.4 mm, and gauges 5 to 13). MSM is close to IFS. Neither region has a
third model or a gauge here, so the AROME zeros cannot be called right or wrong; the new-snow check against the bulletins (note 06 section 4) is the only test and is not affected (section 6).

## 5. Rules tried (all through `fetch.blend.apply_precip_rule`; nothing is scaled or invented)

- **a0 (adopted):** a complete PAST local day on which the primary has exactly 0.0 mm and at least two other models each exceed 1 mm takes the hourly median of those others (the mean of two).
- a1: as a0 but the primary's day total may be up to 1 mm.
- b: every hour takes the median of the available models (three) or the mean (two).
- c: HRRR's own 24 h forecast instead of its past hours (needs the Previous Runs API; not wired into the pipeline).

Storm-day ratio (model / gauge, nearest cell) at Snowbird / Atwater / Brighton / Mill-D North, pooled ratio, and false-alarm days (gauge did not rise, model 1 mm or more):

| December (acceptance period) | Snowbird | Atwater | Brighton | Mill-D | pooled | false alarms | verdict |
|---|---|---|---|---|---|---|---|
| original | 0.41 | 0.32 | 0.75 | 0.30 | 0.38 | 0 | |
| a0 | 0.50 | 0.38 | 1.05 | 0.49 | 0.49 | 0 | closer at all four, max 1.05: **passes** |
| a1 | 0.50 | 0.38 | 1.05 | 0.49 | 0.49 | 0 | same as a0 in December |
| b | 0.41 | 0.37 | 0.89 | 0.45 | 0.44 | 0 | Snowbird not closer (14.6 to 14.4 mm): fails |
| c | 0.56 | 0.37 | 0.35 | 0.72 | 0.50 | 0 | Brighton 0.75 to 0.35: fails |

| 20 to 29 Nov, re-fetched (supporting only) | Snowbird | Atwater | Brighton | Mill-D | pooled | false alarms | verdict |
|---|---|---|---|---|---|---|---|
| original | 0.51 | 0.49 | 0.49 | 1.46 | 0.59 | 0 | |
| a0 | 0.63 | 0.49 | 0.49 | 1.46 | 0.63 | 0 | fires only at the Snowbird cell (HRRR 0.0); no station worse |
| a1 | 0.63 | 0.59 | 0.59 | 1.78 | 0.72 | 0 | Mill-D rises above 1.3: fails |
| b | 0.34 | 0.36 | 0.34 | 1.03 | 0.42 | 0 | worse at three stations: fails |
| c | 0.93 | 0.78 | 0.78 | 2.33 | 0.98 | 1 | Mill-D 2.33, one false alarm (27 Nov): fails |

Acceptance: (i) ratio closer to 1 at all four stations without going above 1.3; (ii) false-alarm days up by at most one; (iii) France new-snow ratio not further from 1; (iv) full suite passes.
a0 meets (i) and (ii) in December and does no harm in November. (iii) holds by construction: the French and Japanese plans keep the original rule and a0 needs two models besides the primary, which they do not have; the
existing blend tests pass unchanged. (iv) 1380 tests pass. a0 is the narrowest rule that passes, so b was not needed; b and c are **not adopted**. c matches the November gauges best (pooled 0.98) but is worse in December (15 Dec day 1 is 0.0), so it
stays a recommendation for more data.

## 6. What changed

- `fetch/plan.py`: `RegionPlan.precip_rule` (default `"first"` = original). Only the Utah plan sets `"past_artefact_median"`. Setting it back to `"first"` undoes the change.
- `fetch/blend.py`: `apply_precip_rule`; past means hours up to the oldest response's fetch hour, so forecast hours and the current partial day are never touched.
- Provenance: `model_by_hour["precip"]` reads `median(gfs_global,ecmwf_ifs025)` on substituted hours; `precip_by_model_mm` keeps every model's own numbers; substituted hours are not credited to HRRR in `hours_used`;
  `ResortForecast.precip_substituted` (saved in the `.npz`), `has_substituted_precip(lo, hi)` and `precip_note()` (plain sentence naming the days) are new.
- Applied to the cached 21 Dec forecasts for Alta and Snowbird by re-blending from the raw cache offline (no network): 13 and 14 Dec local days substituted (48 hours each). The pipeline then ran offline.
- Two one-line changes are needed OUTSIDE `fetch/` for the resort file and the confidence, and were not made here: `score/explain.py` `day_confidence`:
  `if _handover_precip_mismatch(fc, snap_h, p) or fc.has_substituted_precip(lo, hi): return "low"` and `export/build.py`, after `notes = list(NOTES)`:
  `if (n := fc.precip_note()): notes.insert(0, n)`. Without the first, a substituted past day can still come out "medium" (the existing HRRR-against-IFS disagreement only lowers it by one step; past days are capped at medium).

## 7. What remains

- The rule only repairs days on which HRRR is exactly zero. At the Alta cell on 28 Nov HRRR gave 0.8 mm and a0 would not fire; a1 would, but overshoots at Mill-D. The pooled ratio is still 0.49 in December.
- Coarse-model under-prediction at altitude is NOT fixed: on wet days GFS and IFS give about 0.3 to 0.6 of the gauges, and HRRR cells sit 200 to 260 m above the stations. Gauge catch of snow is not corrected either.
- Utah only, two resorts, two storms in December: the evidence is thin. The rule is cheap to remove (one plan field).

## 8. Next experiment

1. Log HRRR `precipitation` and `precipitation_previous_day1` for the Utah cells every day (about 2 weighted calls) beside SNOTEL for a month, then choose between a0 and c with at least five storms.
2. Add SNOTEL stations (at least eight) so that the cell-by-cell result is not four stations on two cells.
3. Ask whether Open-Meteo documents which HRRR lead hours fill the past series (unverified here); if it is the first forecast hour, the spin-up explanation can be tested directly.
4. Count how often a0 fires per month; a rule that fires on more than a few days a month needs another look.
