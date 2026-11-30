# 08. Powder-day probability from an ensemble (first version)

Status: first version, 2026-11-30. Code: `src/powder_atlas/probability/`, fetch side
`src/powder_atlas/fetch/ensemble.py`. Output: `web/public/data/probability/` (contract section
"Probability files").

## 1. What it is and is not

It answers one question per resort, band and day: "how many of the ensemble's weather outcomes
give a powder day?" It is a share of members, rounded and put into words.

It is NOT the powder score (six components, needs the full snow state model and the
deterministic high-resolution models). It is NOT a calibrated probability (section 5). It never
feeds the score and is shown next to it, never merged into it.

## 2. Data

- Model: ECMWF IFS ensemble 0.25 degree (about 25 km), Open-Meteo id `ecmwf_ifs025` (answers as
  `ecmwf_ifs025_ensemble`), 51 members (control plus 50), hourly output. Checked 2026-11-30:
  9 days of hourly values (1 past + 8 forecast) all non-null; precipitation arrives as 3 h
  block totals spread evenly over the hours (and over longer blocks later in the run).
- Variables: `precipitation` and `temperature_2m`, per member. Pressure levels and humidity per
  member cost too much (every member counts as a variable).
- Request: `ensemble-api.open-meteo.com/v1/ensemble`, `elevation=nan` (cell height, as in the
  deterministic chain), `cell_selection=nearest`, `timezone=GMT`, `past_days=2` (was 1; Open-Meteo counts from the UTC date, so with 1 a US evening lost today's window; the cost is unchanged, `max(1, days/14)`; offline runs may still read answers cached with 1),
  `forecast_days=8`. 12 locations per request, through the shared polite client
  (`EnsembleClient` in `fetch/ensemble.py`: cache max age 3 h, shared ledger and caps, stop on 429).
- Cost (verified from `X-RateLimit-Cost`): 2 variables x 51 members / 10 = 10.2 per location.
  A full run of 36 resorts costs 367.2 weighted calls (3 requests); a re-run inside 3 h costs 0.
  One run a day is 3.7 % of the free allowance; two a day 7.3 %.

## 3. Method, step by step

1. Per member and hour, band temperature = member 2 m temperature moved from the ensemble cell
   height to the band height with a fixed 6.5 K/km (HEURISTIC; the cell is often 300-700 m
   from the resort bands, so the correction is large; the deterministic chain uses pressure
   levels and is better).
2. Relative humidity = the deterministic chain's band RH for that hour from the cached blended
   forecast, else 85 % (HEURISTIC; same for all members). Pressure = standard atmosphere at the
   band height.
3. Wet bulb (`physics.thermo.wet_bulb_c`) then snow fraction (Wang 2019,
   `snow_fraction_wang`). Snow water = precipitation x fraction, rain = the rest.
4. New-snow density = mean of Hedstrom-Pomeroy (band temperature) and Crocus (band temperature
   and the deterministic band wind, capped as in the chain; dropped where there is no wind) from
   `physics.density`. Kuchera needs a temperature profile and is not available. Fresh depth per
   hour (cm) = 100 x snow water (mm) / density (kg/m3).
5. Per member and local day: the 24 hourly values `h-23 .. h`, where `h` is the hour stamped
   09:00 local (`export.build.snapshot_index`, same as `snow.snapshot.band_summary`). Sums of
   new snow (cm), snow water, rain, precipitation; mass-weighted mean density; whether the wet
   bulb stayed below 0 C in all 24 hours.
6. Per resort, band and day, over the members with finite values (the count `n_members` is stored):
   - `p_ge_5cm`, `p_ge_15cm`, `p_ge_30cm`: share of members with at least that new snow.
   - `p_rain`: share with at least 1 mm of rain at the band.
   - `new_snow_cm`: p10, p50, p90 (linear quantiles over the members).
   - `p_powder_day`: share with new snow >= 15 cm AND mean density <= 110 kg/m3 AND rain < 1 mm
     (HEURISTIC definition, chosen to be simple and explainable; thresholds are inclusive).
   - `precip_24h_mm` p10/p50/p90 and `precip_spread_mm` = p90 - p10, a plain uncertainty number.
   - `p_cold_all_day`: share with wet bulb below 0 C in every hour of the window.
7. Days: today (local date) and up to seven days ahead, as far as a full 24 h window ends inside
   the data (7 to 8 days). Past days are omitted: an ensemble is a forecast.

## 4. Display

Words first, numbers second, no false precision. Strings are in the file (`display`):
percentages to the nearest 5 %, below 2.5 % shown as "< 5 %", from 97.5 % as "> 95 %", never "0 %"
or "100 %" (the schema rejects them). The raw fraction is stored next to the string. Words for
`p_powder_day`: very unlikely (< 5 %), unlikely, possible, about even, likely, very likely
(>= 85 %); bins are a HEURISTIC, applied to the displayed percentage. Suggested wording: "Powder day: possible (25 %), 12 of 51
members", always with "ensemble forecast, not calibrated". Show the `notes` text behind an
info control. Put it in its own block next to the score. Show the range ("typical 7 cm,
middle 80 % of members 2-14 cm") rather than one number. "Middle 80 % of members" is the
range from the 6th lowest to the 6th highest of 51 members; it is NOT a plausible range, and the
detailed model fell outside it on 22 of 252 resort-days (mid band, rounded cm) in the first run.
Strings: "typical 3 cm, middle 80 % of members up to 8 cm" (lower end under 1 cm), "about 2 cm"
(both ends equal), "typical: little (under 1 cm), ..." (median under 1 cm). Every percentage is
the share of the 51 ensemble members and `notes` says so; do not call it a "chance" without
"share of members" next to it. The word is binned on the DISPLAYED percentage (a share that shows
"5 %" is "unlikely", not "very unlikely"). `precip_spread_mm` is stored but not shown.

Freshness fields: `fetched_at` is when the ensemble answer was fetched (a cached answer is older
than `generated_at`; `--offline` accepts any age), `run_age_hours` is `generated_at - fetched_at`
at build time, in each file and in `index.json` (there for the oldest file). Each index day has
`display_p_powder_day`, the mid-band share as the same display string as the resort files. `kind` is
`today` exactly for the resort's local date of "now" (as the deterministic export); the first day
can be `forecast` only if today's window is missing from the data. The index lists only files
written in the run or fetched within 24 h. A member set under 40 is refused.

## 5. Limitations (read before using)

- Not calibrated. A 25 km global ensemble is usually under-dispersed (members too alike), and
  it smooths mountains, so orographic precipitation is under-predicted. Both push the share of
  members above a big threshold DOWN. Nothing is corrected here; we have no observations to fit
  a correction yet. A shown "< 5 %" can still happen.
- Resolution: one cell for all bands; the cell height differs from the bands (here between
  -721 m and +544 m from the mid band; median -286 m). Precipitation is not changed with
  height (scale 1.0 as in the chain).
- Fixed lapse rate, fixed or deterministic-borrowed RH and wind, no inversion, no
  profile-based density: all members get the same humidity and wind, so the spread is
  temperature and precipitation spread only and underestimates the real uncertainty.
- Days 5 to 7 come from 6-hourly blocks spread evenly over their hours; the 24 h window cuts those
  blocks at both ends, so the amount there is a pro-rata share of the edge block, not an observed split.
- Precipitation timing within a 3 h block is evenly spread, so a rain/snow switch inside a
  block is smoothed.
- No state model: no settling, wind transport, crust or sun. Density is the new-snow density
  only; the definition is therefore not "powder quality".
- Sanity check 2026-11-30 against the deterministic chain (mid band, 252 resort-days): ensemble
  median new snow vs deterministic `new_snow_24h_cm`: median difference 0.0 cm, ratio of
  totals 0.86, correlation 0.85, deterministic value inside the ensemble p10-p90 on 83 % of
  days. Largest gaps: Asahidake (deterministic 38 vs 18 cm, 28 vs 8 cm) and the two Utah
  resorts on 2026-12-02 (11-16 vs 1.5 cm), where a 5 km or 3 km model sees what the 25 km
  ensemble cannot. No factor-of-two bias.

## 6. Evaluation later

Reliability diagram and Brier score for `p_ge_15cm`, `p_ge_5cm` and `p_powder_day` against
observed new snow: SNOTEL (Utah, 24 h snow depth change and SWE), AMeDAS snow depth (Japan),
and Meteo-France / SLF stations where licensed (the evaluation plan in
`05_evaluation_plan.md` lists them). Bin forecasts by predicted share (0-5, 5-15, ... 95-100 %),
compare with the observed frequency, by lead time and region. Needs about one season of daily
forecasts. FORECASTS MUST BE ARCHIVED FROM NOW ON: the ensemble API keeps only about 3 days of
past data, so a missed run cannot be recovered.

Proposed archive: copy each run's resort files to
`data/archive/probability/{run_date_utc}/{resort_id}.json` (outside `web/`, outside
`data/cache/`, git-ignored, about 12 kB per resort and run, 0.4 MB a day), plus, for a proper
re-analysis, the per-member 24 h new snow (51 numbers per band and day) as one `.npz` per run.
Observations join on resort, band elevation and local date. Archive the run once per day at a
fixed hour, so lead time is exact. Not implemented in this first version.

## 7. Open decisions for later

- Add `relative_humidity_2m` per member (+ 50 % cost, 551 per run) if the constant-RH
  assumption turns out to matter in the reliability data.
- Add AIFS ensemble (also 51 members, 6 h) as a second, independent member set.
- Calibrate against observations (quantile mapping of the member totals) only after section 6
  has a season of data, and only with the raw value kept in the file.
