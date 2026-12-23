# 12. The all-resorts summary file (`data/summary.json`)

One compact file for all resorts, for "when is the next snow?". It costs no extra weather calls.
Code: `src/powder_atlas/summary/` (gathering) and `src/powder_atlas/probability/storms.py`
(snowy spells). Nothing here has been checked against observations.

## 1. How it is built

1. The forecast stage writes `index.json` and `resorts/{id}.json`.
2. The ensemble stage writes `probability/{id}.json`, now with an optional `storms` key: only
   this stage holds the hourly series of each run.
3. `python -m powder_atlas.summary` reads those files and writes `summary.json`. It uses no
   network. In the site workflow it runs after the ensemble stage and may fail without stopping
   the deploy.

If the ensemble file of a resort is missing, unreadable or more than 24 hours old (by
`fetched_at`), the file is still written and every run figure for that resort is null or
"unavailable".

## 2. Fields

Top: `schema_version` 1; `generated_at`; `source_generated_at` and `source_fetched_at`, each
`{forecast, ensemble}` (ensemble: the oldest used, or null); `height` "mid"; `method` and
`caveats` (sentences); `resorts` keyed by id.

Height: "mid mountain" is the resort's mid elevation, the same band as
`index.json` `outlook[].new_snow_24h_cm` (`export/build.py` fills it from the mid band).

Per resort:

| Field | Meaning |
|---|---|
| `status` | Main forecast: `ok`, `stale`, or `unavailable` |
| `ensemble` | `ok`, `old`, `missing` |
| `mid_elevation_m` | Height of the figures |
| `days[]` | Resort-local today onward, at most 7 |
| `days[].new_snow_cm` | Copied from `index.json`: 24 hours to 09:00 local |
| `days[].p10/p50/p90` | New snow in the same window across the runs |
| `days[].p_powder_day` | Share of runs with a powder day (doc 08) |
| `days[].p_15cm` | Share of runs with 15 cm or more |
| `days[].main_outside_range` | Main number misses p10..p90 by 1 cm or more (rule of thumb) |
| `days[].wind_max_top_kmh` | Upper mountain day maximum, main forecast |
| `days[].score`, `class` | As published in `index.json` |
| `totals` | Main forecast summed over today + 2 and today + 6; null if any day is missing |
| `storms` | Section 3 |
| `next_powder_day` | Section 4 |
| `sunny_powder[]` | Section 5 |

Today's `new_snow_cm` fell before 09:00 today, so a total "from today" includes last night.

## 3. Snowy spells

All thresholds are rules of thumb (`StormRules`).

- Input: each run's new snow per hour at mid mountain (the method of doc 08), from the present
  hour to the end of local day today + 6. Runs with a gap in that range are left out.
- A snowy hour has at least 0.25 cm. The source gives 3-hour totals spread evenly over the
  hours (6-hour totals further ahead), so this is 0.75 cm in a 3-hour step: steady light snow or
  more, not flurries.
- Snowy hours fewer than 12 hours apart are one spell. A spell needs 5 cm in all. On the cached
  run of 21 December 2026 these rules gave a median spell of 18 hours and 90 % under 42 hours; a
  rate of 0.1 cm per hour joined a quarter of spells into runs longer than two days.
- Matching: take the hour at which the most runs have a spell (earliest on a tie). Each run gives
  at most one spell, the nearest to that hour and no more than 12 hours from it. Groups holding
  under 3 in 10 runs are dropped. Then every spell centred inside the group's median start and
  end is set aside and the step repeats. At most 3 spells are written, in time order.
- `status`: `found`; `scattered` (no group reaches 3 in 10 although at least half the runs have
  some spell); `quiet`; `unavailable`.

Per spell: `total_p10_cm`, `total_p50_cm`, `total_p90_cm` are over the runs that have the spell,
rounded to 5 cm. `share_runs` and `share_runs_15cm` are shares of all runs.
`start_spread_h` is the 10th to 90th percentile of the start hours.
`timing_agrees` is false when under half the runs share the spell or the spread is over 24 hours
(for snow already falling, the spread of the end hours); then `start` and `end` are null.
`under_way`: at least half of the matched runs are snowing now; `start` is null and totals count
from now. `open_end`: at least half may still be snowing when the range stops; `end` is null.
`end` is also null when the end hours spread over 24 hours.

`start` and `end` are `{date, part}` in resort time: night 00-06, morning 06-12, afternoon
12-18, evening 18-24. `part` is null when the spread is over 12 hours. No clock times.

Because a run only matches within 12 hours, runs that disagree widely on timing mostly show up
as a low `share_runs` (and so `timing_agrees` false), not as a large spread.

## 4. Next likely powder day

From the run share alone, mid mountain, today onward. `likely`: the first day with a share of at
least 0.5. Otherwise `possible`: the first day with at least 0.3. Otherwise `none`, but only if
at least 6 days have run figures, else `unavailable`. `in_10` is the share times ten rounded
down, so 4.9 in 10 never reads as 5. The published score of the day is included so the page can
say when it is under 40. A powder day is the rule of doc 08 (15 cm, light, no rain).

## 5. Sunny powder

Rule of thumb, today and two more days, main forecast only: new snow by 09:00 of at least 10 cm,
mean cloud cover under 40 % and strongest upper mountain wind under 30 km/h over the hours 09:00
to 12:00. `flag` is false as soon as one condition fails, null when one is unknown and none
fails. The inputs are written too. It says nothing about conditions on off-piste slopes.

## 6. Caveats and what is unverified

- The runs are coarse (about 25 km) and are not the main forecast. Shares are not calibrated.
  On the 21 December cache the main number missed p10..p90 by 1 cm or more on 37 of 252
  resort-days (28 above, 9 below).
- No threshold here has been compared with observed snow, cloud or wind.
- Spell matching has been checked on synthetic series and one cached ensemble run only.
- Cloud forecasts days ahead are weak and mountain fog is not resolved.
- Not avalanche information. Clear days after heavy snow can be days of high avalanche danger;
  a page showing the sunny flag must link the official bulletin beside it.

## 7. One cached run, for scale (21 December 2026, 36 resorts)

35 resorts with a spell, 1 quiet; 51 spells, 20 without agreed timing; next powder day likely 11,
possible 5, none 20; 5 sunny flags of 108 resort-days; file 83 kB (9 kB compressed).
