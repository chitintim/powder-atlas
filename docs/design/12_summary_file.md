# 12. The all-resorts summary file (`data/summary.json`)

One compact file for all resorts, for "next snow in the forecast runs". It costs no extra
weather calls. Code: `src/powder_atlas/summary/` (gathering) and
`src/powder_atlas/probability/stretches.py` (the stretches). Nothing here has been checked
against observations.

## 1. How it is built

1. The forecast stage writes `index.json` and `resorts/{id}.json`.
2. The ensemble stage writes `probability/{id}.json`, with an optional `stretches` key: only
   this stage holds the hourly series of each run.
3. `python -m powder_atlas.summary` reads those files and writes `summary.json`. It uses no
   network. In the site workflow it runs after the ensemble stage and may fail without stopping
   the deploy.

If the ensemble file of a resort is missing, unreadable or more than 18 hours old (by
`fetched_at`; rule of thumb, the same limit as the pages), the file is still written and every
run figure for that resort is null, with `stretches.status` "unavailable". The age is checked
when the file is built; a page must check it again when it shows it.

## 2. Fields

Every field is optional for a reader. Missing or null means "Not available", never zero.

Top: `schema_version` 1; `generated_at`; `source_generated_at` and `source_fetched_at`, each
`{forecast, ensemble}` (ensemble: the oldest used, or null); `height` "mid"; `method` and
`caveats` (sentences); `resorts` keyed by id.

"Mid mountain" is the resort's mid elevation, the band of `index.json`
`outlook[].new_snow_24h_cm`. A day is the 24 hours to 09:00 resort time on its date.

Per resort:

| Field | Meaning |
|---|---|
| `status` | Main forecast: `ok`, `stale`, or `unavailable` |
| `ensemble` | `ok`, `old` (over 18 hours), `missing` |
| `mid_elevation_m` | Height of the figures |
| `days[]` | Resort-local today (at build time) onward, at most 7 |
| `days[].date` | The day |
| `days[].new_snow_cm` | Main forecast, copied from `index.json` |
| `days[].p10/p50/p90` | New snow in the same window across the runs |
| `days[].p_5cm` | Share of runs with 5 cm or more |
| `days[].p_powder_day` | Share of runs with a powder day (section 4) |
| `days[].p_15cm` | Share of runs with 15 cm or more |
| `days[].main_outside_range` | Main number misses p10..p90 by 1 cm or more (rule of thumb) |
| `days[].wind_max_top_kmh` | Upper mountain day maximum, main forecast |
| `days[].score`, `class` | As published in `index.json` |
| `totals` | Main forecast summed over today + 2 and today + 6; null if any day is missing. Both include today's figure, which fell before 09:00 today: a page counting from tomorrow must add up `days` itself |
| `stretches` | Section 3 |
| `sunny_powder[]` | Section 5 |

`days[].p_5cm` counts every run that has that day; the stretch shares count only runs without
a gap in any checked day, so the two can differ slightly when a run has a gap.

## 3. Next snow: the stretches

All thresholds are rules of thumb (constants in `stretches.py`).

1. Days checked: build day + 1 to + 6, resort time. Today is left out: its figure is already
   the headline. The range ends early where fewer than 40 runs have data.
2. Runs with a gap in any checked day are left out. Fewer than 40 runs left, or fewer than
   3 consecutive days: `unavailable`.
3. A day qualifies when at least 0.5 of the runs have 5 cm or more at mid mountain,
   unrounded.
4. A stretch is consecutive qualifying days. One failing day ends it. No bridging.
5. For a stretch of 1 to 3 days each run is summed over the whole stretch. The range is the
   10th to 90th percentile over ALL runs, each taken outwards to a run's own value, then
   rounded down (low end) and up (high end) to 5 cm, so at least 8 in 10 runs lie inside it.
6. A stretch of 4 days or more has no total. A page can show the day in it with the highest
   `p50` (earliest on a tie).

`stretches` fields:

| Field | Meaning |
|---|---|
| `status` | `found`, `none` (no day qualifies), `unavailable` (all other fields null, `list` empty) |
| `n_runs` | Runs used |
| `first_day`, `checked_to` | First and last day checked |
| `share_runs_any_day` | Share of runs with 5 cm or more on at least one checked day |
| `list[]` | Every stretch, in date order |
| `list[].start_date`, `end_date`, `n_days` | The days |
| `list[].open_end` | The stretch includes `checked_to`; the snow may go on |
| `list[].min_day_share`, `max_day_share` | Lowest and highest daily share of runs with 5 cm or more |
| `list[].total_p10_cm`, `total_p90_cm` | Whole-stretch range, already rounded to 5; null if over 3 days |
| `list[].share_total_15cm` | Share of runs with 15 cm or more in total; null if over 3 days |
| `list[].main_total_cm` | Main forecast summed over the same days (`days[].new_snow_cm`); null if over 3 days or a day is missing. Filled only in `summary.json`; always null in `probability/{id}.json` |

The file does not say which stretch is current. A page shows the first whose last day's 09:00
has not passed, and calls it under way once 09:00 on the day before its first day has passed,
both by the clock in the resort's zone. A page compares `main_total_cm`, rounded half up to a
whole cm, with the printed range.

Known limits:

- A day near half of the runs can count in one update and not in the next, so a stretch can
  appear, vanish, split or change length between updates.
- The share of a stretch is per day. It does not mean the same runs have snow on every day.

## 4. Powder day

`p_powder_day` is the share of runs in which, at mid mountain, in the 24 hours to 09:00, all
three hold: 15 cm or more of new snow; mean new-snow density of 110 kg/m3 or less (light
snow, estimated by a rule from temperature and wind, not measured); under 1 mm of rain (doc
08). It is not the powder score. True one-line wording: "6 in 10 forecast runs have 15 cm or
more of light new snow, with under 1 mm of rain, at mid mountain."

## 5. Sunny powder

Rule of thumb, today and two more days, main forecast only: new snow by 09:00 of at least 10 cm,
mean cloud cover under 40 % and strongest upper mountain wind under 30 km/h over the hours 09:00
to 12:00. `flag` is false as soon as one condition fails, null when one is unknown and none
fails. The inputs are written too. It says nothing about conditions on off-piste slopes.

## 6. Caveats and what is unverified

- The runs are coarse (about 25 km), come from one model and are not the main forecast. Shares
  are not calibrated probabilities. The model tends to give too little in big mountain
  snowfalls (unverified here).
- No threshold here has been compared with observed snow, cloud or wind.
- Cloud forecasts days ahead are weak and mountain fog is not resolved.
- Not avalanche information. Clear days after heavy snow can be days of high avalanche danger;
  a page showing the sunny flag must link the official bulletin beside it.

## 7. One run, for scale (23 December 2026, 36 resorts)

18 resorts with a stretch, 18 with none, 0 unavailable. First stretches: 4 of 1 day, 12 of 2 or
3 days, 2 of 4 days or more. Main total against the first stretch's range: 11 inside, 4 above,
1 below, 2 with no total. File 78 kB.
