# Model hand-over: how big are the steps, and does an offset help?

Written 2026-11-30. Offline, on the 36 cached forecasts. Reproduce with
`uv run --group ml python -m powder_atlas.evaluation.handover`.

## 1. The question
Each forecast is built from a high-resolution regional model for the first 2.5 to 3.5 days
(AROME, JMA MSM, HRRR) and a global model after that (IFS, GFS). At the hour the source
changes, the temperature at a band can step. Two things are asked here. How big are the steps
now, after the fixed -6.5 K/km rule for bands below a model's cell? And does a principled
correction clearly help? A first attempt (an offset from raw 2 m temperatures, applied to the
whole column) made it worse and is off.

## 2. How a step is measured

Per resort and band: `step = mean(next 6 h) - mean(previous 6 h)` of the band series, taken
across the hand-over. The hours are the first and last hour at which the surface or the
profile group changes model. They are the same hour at 18 resorts (Alps, Utah) and differ by
2 h at the 18 Japanese resorts (profile switches 2 h later); the window spans both.

The fallback's own change is subtracted (`net = raw - own`). Otherwise a real cold front
arriving at the hand-over hour would count as an artefact. The hand-overs fall in the
afternoon (13 to 16 UTC in the Alps and Utah, 07 UTC in Japan), so the 6 h after are usually
cooler by the daily cycle alone: the median absolute raw step at the base band is 3.9 K, most
of it not an artefact.

* Temperature, band at or below the fallback's cell (37 cases): the fallback's own 2 m
  temperature moved to the band with the band's rule (-6.5 K/km). That series exists on both
  sides of the hand-over.
* Everything else (71 cases), and wet-bulb and snow fraction (no humidity per model is stored):
  a 24 h-lagged difference of the blended series, the same two 6 h windows one day earlier,
  inside the primary model. This removes the daily cycle but not a front. It is a weaker
  control.

For a band below BOTH cells the net step is exactly the primary-minus-fallback band difference
in the last 6 h before the hand-over, because the fallback's own change cancels. That matters
for section 5.

## 3. Results now (no correction)

108 resort-band cases. Net step in K (temperature, wet-bulb) and as a fraction (snow fraction).

| quantity | band | median abs | mean | p90 abs | max abs |
|---|---|---|---|---|---|
| temperature | base | 1.35 | +0.23 | 3.71 | 5.13 |
| temperature | mid | 2.19 | -0.73 | 4.87 | 8.44 |
| temperature | top | 1.40 | -1.74 | 3.89 | 8.50 |
| wet-bulb | base | 1.24 | -0.32 | 3.19 | 4.21 |
| wet-bulb | mid | 1.13 | -0.70 | 3.95 | 5.84 |
| wet-bulb | top | 0.51 | -0.89 | 2.53 | 5.65 |
| snow fraction | base | 0.10 | +0.04 | 0.31 | 0.53 |
| snow fraction | mid | 0.00 | +0.05 | 0.28 | 0.58 |
| snow fraction | top | 0.00 | +0.06 | 0.30 | 0.62 |

The earlier figures (1.5, 1.1, 0.1 K) did not subtract the fallback's own change. With it
subtracted the top band is no longer quiet: its median is 1.4 K.

By position of the band relative to the two cells (temperature):

| band position | cases | median abs | p90 | max |
|---|---|---|---|---|
| below both cells | 33 | 1.47 | 3.61 | 5.13 |
| between the cells | 14 | 2.40 | 4.22 | 6.26 |
| above both cells | 61 | 1.53 | 3.92 | 8.50 |

Bands between the two cells are the worst; the largest single steps are above both cells.
Figure: `figures/04_step_histogram.png` (net temperature steps per band).

### Rain and snow
A flip is: mean snow fraction 6 h before and 6 h after on opposite sides of 0.5, with at least
0.1 mm of precipitation in an hour somewhere in the 12 h. There are 4 flips in 108 cases, all
in Japan on 2026-12-03 (hand-over 07 UTC), none in the Alps or Utah:

| resort | band | band height (m) | net snow-fraction step |
|---|---|---|---|
| hakkoda | mid | 995 | +0.58 |
| hakkoda | top | 1311 | +0.56 |
| hakuba | top | 1829 | +0.62 |
| shiga-kogen | top | 2303 | -0.17 (crosses 0.5 in the raw series) |

The first three flip towards snow after the hand-over: the band is 4 to 6 K colder in the
global model there (section 4).

## 4. Diagnosis of the worst cases

All ten largest net temperature steps (K), with the heights of the two cells and the band:

| resort | band | z band | primary cell | fallback cell | net step |
|---|---|---|---|---|---|
| sainte-foy-tarentaise | top | 2620 | AROME 1651 | IFS 2580 | -8.5 |
| chamonix | mid | 2230 | AROME 1916 | IFS 2187 | -8.4 |
| courchevel | mid | 1905 | AROME 2063 | IFS 1463 | +6.3 |
| hakkoda | top | 1311 | MSM 686 | IFS 276 | -6.2 |
| alpe-d-huez | mid | 2220 | AROME 1919 | IFS 1744 | -5.6 |
| hakkoda | mid | 995 | MSM 686 | IFS 276 | -5.5 |
| la-grave | base | 1457 | AROME 2292 | IFS 2392 | +5.1 |
| hakuba | top | 1829 | MSM 1294 | IFS 1580 | -4.4 |
| sainte-foy-tarentaise | mid | 2065 | AROME 1651 | IFS 2580 | -4.3 |
| flaine | mid | 1585 | AROME 1914 | IFS 1483 | +4.1 |

Causes, from the hours around the hand-over (UTC 16 on 2 Dec in the Alps):

* A surface-based cold layer in IFS, with a warm free atmosphere above (sainte-foy top,
  chamonix mid, alpe-d-huez mid). Sainte-foy: the IFS cell is at 2580 m with a 2 m temperature
  of -5.9 C, while its 850 hPa level (1582 m) is +8.1 C. Levels below the cell are dropped, so
  the next usable node is 700 hPa at 3152 m (-0.8 C), and a band 40 m above the cell takes
  almost the cell's -5.5 C. AROME has its cell at 1651 m and a warm column above it, so the
  same band was +1.6 C one hour earlier. Both models are right about their own column; the
  band sits in a model's surface layer in one and in free air in the other. Cause: a 2 m
  inversion in one model plus a band that lies just above that cell.
* Band between the cells (courchevel mid, flaine mid, sainte-foy mid): profile-based on one
  side, lapse-extrapolated from 2 m on the other. Courchevel mid at 1905 m is 158 m under the
  AROME cell and 442 m above the IFS cell. AROME gives 2 m (-0.6 C) plus 1.0 K, IFS gives its
  profile (+4 C). This is the spec's "profile versus fixed lapse" mismatch.
* Different cell heights with the band below both (la-grave base, 1457 m): AROME 2292 m and
  IFS 2392 m are both far above the band. The 2 m difference is +4.5 K; the lapse over the 100 m
  cell difference explains only 0.7 K of it. The rest is the models' own difference, with a
  large daily swing.
* Japan (hakkoda, hakuba): the bands are 250 to 650 m above both cells, so both sides come
  from the profile. The hand-over is at 16:00 local and the profile switches 2 h after the
  surface, in the evening cooling. The 24 h-lagged control is weak here (raw -4.7 K, net -6.2 K
  at hakkoda top), so part of these steps may be real cooling.

None of these is a bug in the interpolation: the step is the difference between two models' columns.

## 5. The correction tried

Behind a new flag `handover_band_correction` (default False; `handover_correction` keeps the old
whole-column offset, which was measured worse and has its own test). For each hand-over, for
bands at or below BOTH cells: each model's 2 m temperature moved to the band with -6.5 K/km
from its own cell height; the mean difference primary minus fallback over the last 24 h is
added to the fallback after the hand-over and fades linearly to zero over 48 h. Relative
humidity is built before the shift and stays as it was (the dew point is not carried along);
precipitation is untouched; the freezing level (display only) is untouched. Bands above either
cell (the profile range) get no correction and are counted (`ResortMet.handover_uncorrected`).
It applies to 33 of 108 cases: base 29, mid 4, top 0. The other 75 are not corrected at all.
The 24 h window and 48 h fade were fixed in advance and not varied.

## 6. Acceptance test and outcome

Over the 33 cases where it applies (net steps before to after):

| criterion | before | after | result |
|---|---|---|---|
| (a) median abs temperature step falls by at least 30 % | 1.47 K | 1.79 K | FAIL (+22 %) |
| (b) p90 and max do not get worse | 3.61 / 5.13 K | 3.25 / 4.90 K | pass |
| (c) rain/snow split not less consistent with the primary's later hours | 0 flips | 0 flips | vacuous |
| (d) full suite and six worked examples unchanged | - | - | not needed, see below |

On (c): the primary model has no hours after the hand-over (its series end there), so there is
nothing to compare with; the flip count among the applied cases is 0 before and 0 after. All
4 flips are in bands the correction does not touch. Other quantities for the same 33 cases:
wet-bulb median abs 1.39 to 0.97 K, p90 3.93 to 2.21 K; snow-fraction median 0.119 to 0.109,
p90 0.34 to 0.47.

Criterion (a) fails, so the default stays False. The flag is off, so the suite and worked
examples are unchanged by construction; they were run (see section 8).

Why it fails: for a band below both cells the measured step is the primary-minus-fallback
difference in the last 6 h before the hand-over. A 24 h mean offset only helps if that last
window is close to the mean. The two models differ with a large daily swing (standard
deviation over the 24 h is 1 to 3 K at most resorts) and the hand-over comes in the late
afternoon, so the mean is a poor stand-in for the last six hours. The correction also shifts
the mean step from +0.29 K to +1.75 K. In the Alps the offset is positive (the global model is
colder) and the last 6 h difference is smaller than the 24 h mean; in Japan the mean is near
zero and the last 6 h are 1 to 4 K colder in the global model, so the offset does not match.

A check outside the acceptance test, not used to decide: a pseudo hand-over at the same clock
hour on each of the 8 previous days (288 cases, base-band rule, where both models exist),
asking whether the 24 h offset predicts the difference in the NEXT 6 h. The median abs
difference falls from 1.39 K to 0.92 K (-34 %) and 64 % of cases improve. So the offset has
some skill for the hours after, and the test above, which compares with the 6 h before, may
understate it. But it can only ever be a partial answer: it reaches 33 of 108 cases, and the
largest steps (bands above a cell, up to 8.5 K) are outside it.

## 7. What was changed

* Behaviour: none. `handover_band_correction` and `handover_window_h` are new parameters,
  default off and 24; `bandmet.handover_band_offsets` and `handover_band_shift` are the
  implementation; `ResortMet.handover_uncorrected` lists bands without a comparison.
* Tests: `tests/snow/test_handover_band.py` (six). A constant offset between two models is
  measured as the step and removed to within 0.1 K at the hand-over hour, halved after 24 h
  and gone at +48 h; a real 6 K change in both models is kept; bands above the cell are
  identical bit for bit; the flag off reproduces the default bit for bit; humidity and
  precipitation are untouched; the offset uses each model's own cell height.
* Spec and `STATUS.md` are not edited: they say the correction is off, which is still true.
  Their step numbers (1.5, 1.1, 0.1 K) are raw steps; section 3 has the net ones.

## 8. What remains

* Steps of 4 to 8 K at bands above or between the cells (61 + 14 of 108 cases). These need a
  comparison of the two models' columns, not an offset: for example, blending the two band
  temperatures over the last day before the hand-over. Not tried.
* An offset that follows the daily cycle (the mean difference at the same clock hours as the
  hours after the hand-over) is the obvious next version of the correction; it was not tried
  because the acceptance window had to be fixed first.
* Precipitation is not addressed. At the hand-over the two models' 72 h precipitation differs
  by more than a factor of 2 at 10 of the 19 resorts that had at least 1 mm in either model;
  17 resorts were too dry to judge. Those days already read `low` confidence.
* Wet-bulb and snow-fraction controls use the 24 h-lag, so a front is not removed from them.
