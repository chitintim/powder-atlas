# 10 - Forecast archive

Status: implemented 2026-11-30. Code: `src/powder_atlas/archive/` (`write.py`, `read.py`,
`cli.py`, `hooks.py`, `layout.py`); file formats in `00_contract_v0.md`, section "Forecast
archive". It answers the proposal in `08_powder_day_probability.md` to keep each run.

## Why

The site shows today's forecast and overwrites it at the next run. Nothing can be said about
how good a one-day, three-day or six-day forecast is unless the forecast as issued is kept.
`05_evaluation_plan.md` needs forecasts by lead time against observations, and the "Next checks"
of `docs/evaluation/02_first_observation_check.md` need the same. Observations can be fetched
later; yesterday's forecast cannot. So from now every online run keeps a compact copy.

## What is stored

Per resort and local day (today and the forecast days; past days are archived short-range
forecasts with a negative lead, and are left out):
- the issue time (the fetch time of the weather data), the lead in local calendar days and in
  hours to the 09:00 snapshot, and the primary source model for that hour;
- per band: 24 h new snow, new-snow density, minimum and maximum temperature, maximum wet-bulb
  temperature, rain, maximum wind, freezing level;
- the best score, all 24 cell scores and classes (contract order), and the day's confidence;
- from the ensemble run: per band the 10th, 50th and 90th percentile of new snow and of 24 h
  precipitation, the member shares (5, 15 and 30 cm, rain, powder day, cold all day) and the
  member count;
- per run (`meta.json`): run time, git commit (when git is there), package version, a hash of
  `ModelParams` (so later analyses can separate model versions), resort count, weighted API
  cost when known (ensemble runs; the pipeline does not know it), and the size, SHA-256 and row
  count of each data file.

Not stored: the hourly series, the `why` texts and headlines, the raw model output, the
per-aspect components. They can be rebuilt from a kept forecast and the commit, or they do not
matter for skill. No user data exists in the project, so there is nothing private in the
archive; it holds forecasts only.

## Format and size

JSON lines, gzip, no pandas (the core dependencies stay as they are). Files are written to a
temporary folder and renamed, so a crash leaves no half run; a run is never overwritten.
Measured on 2026-11-30, first run (36 resorts, from the cached forecasts): 17 kB for the forecast
file, 10 kB for the ensemble file, 27 kB with `meta.json`. The synthetic worst case in the tests
(random values, which compress worse than real ones) is 32 kB and 67 kB. Growth is
`runs per day x run size`: at 4 runs a day and 30 kB a run, about 45 MB a year (4 x 30 kB x 365). Nothing is
pruned automatically; thinning old runs (say, keeping 2 per day after 60 days) is a decision for
the owners and is easy to add. `data/archive/` is git-ignored.

## How the lead-time evaluation will use it

`read.pairs(resort_id, band, variable)` yields `(issue time, valid date, lead days, forecast
value)`. A later script joins each row to the observation of the valid date: SNOTEL snow-water
and depth change (Utah), AMeDAS snow depth (Japan), the French bulletin snowfall, and Swiss
SLF stations; the first observation check has the matching code. Then, by lead day:
- error and bias of 24 h new snow against the observed 24 h change, and the hit rate of
  "15 cm or more";
- reliability of the ensemble shares: group `p_ge_15cm` or `p_powder_day` into bins, compare the
  bin's mean with how often the event was observed (the shares are not calibrated; this is how
  that gets measured, and a calibration could then be fitted and archived under its own version);
- whether the score's ordering of days and resorts agrees with observed snow, by lead time, and
  separately for each `params_hash`, so a parameter change shows up as a version, not as noise.

The issue time is the fetch time, not the model's own initialisation time, which the data
here do not carry; the true lead is a few hours longer. Within one local day the lead is exact
only to that.

## Caveat

The archive only fills when somebody runs the pipeline online and keeps the data folder. The
scheduled `Site` workflow does not keep it. A job that does is the owners' decision; without one
the archive has gaps, and a skill statistic must say how many runs stand behind it. Runs made with
`--offline` are replays of an older fetch and are not archived unless `--archive` is passed.
