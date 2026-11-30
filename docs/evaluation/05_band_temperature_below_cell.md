# Band temperature below the model cell: why La Grave got worse
Date: 2026-11-30. Status: diagnosis only; no model code was changed.
Re-run: `uv run --group ml python -m powder_atlas.evaluation.band_temp_study` (offline, cached forecasts and bulletins).

## 1. The question

Today the rule for a band below the weather model's grid cell became "cell 2 m temperature plus
6.5 K per km down to the band". The re-run of the observation check (addendum of
`02_first_observation_check.md`) says this helped at Les Deux Alpes and three Utah stations, but at
La Grave the new snow against the French bulletin went from 0.94 to 0.50 of the bulletin at the
nearest band. Why, and is La Grave alone?

## 2. What was looked at

- La Grave, every precipitation hour (model precipitation of at least 0.1 mm) in the bulletin
  days 21 to 29 Nov that have snow (21, 23, 24, 25, 26, 27 Nov; the Oisans bulletin gives 0 on 22 Nov and the
  heavy model precipitation of 22 Nov 07 to 23 UTC belongs to bulletin day 23, 20 to 40 cm).
- Per hour and band: cell height, which model supplied surface and profile, 2 m temperature at the
  cell, band temperature and wet-bulb from the production `band_meteorology`, snow fraction, and the
  free-air temperature at the band height from the pressure levels (`vertical` helpers, levels only).
- The same for all 16 French resorts, and a scratch recomputation of snow under a hypothesis rule.
- Caveat on "free air": the production code discards pressure levels below ground + 50 m. Those
  never reach a band below the cell (0 of 57 hours at La Grave; the lowest usable level is about
  2990 m). The free-air number here therefore uses the raw levels including those under the cell
  (925 hPa at 810 m, 850 hPa at 1499 m), which are the model's own extrapolation. It is a second
  opinion, not an observation.

## 3. La Grave numbers

Cell: AROME 2292 m (IFS 2392 m). Surface and profile both come from AROME in all 57 precipitation
hours, so there is no model mix-up. Bands: base 1457 m (835 m below the cell), mid 2500 m, top 3543 m.
Bulletin altitude is 1800 m, so the nearest band (base) is 343 m lower than the bulletin.

| 22 Nov UTC | cell T2 | base T now | base free air | base wet-bulb | snow fraction | precip mm |
|---|---|---|---|---|---|---|
| 07 | -1.3 | 4.1 | 5.9 | 2.3 | 0.05 | 2.4 |
| 08 | -1.0 | 4.4 | 5.4 | 2.7 | 0.02 | 3.8 |
| 10 | -0.4 | 5.0 | 5.1 | 3.2 | 0.01 | 1.6 |
| 11 | -0.1 | 5.3 | 5.4 | 3.0 | 0.01 | 3.3 |
| 16 | -2.4 | 3.0 | 3.2 | 0.9 | 0.45 | 1.7 |

What goes wrong, in plain words: it is not the lapse rate. In 17 precipitation hours the base band
is rain-dominated (snow fraction under 0.5, 37 of 93 mm). In those hours the cell is at -1.9 C on
average, the band comes out at +3.5 C, wet-bulb +1.7 C, and the free-air profile at 1457 m says +3.9 C.
The two methods agree within 0.6 K over all 57 hours (now minus free: -0.6 K at base). The model's
own warm sector on 22 Nov morning puts 1457 m above freezing, so 43 of 93 mm at the base band are rain.
The 6.5 K/km rule is not too warm here, the 0.94 before was too cold in some hours (the addendum calls it
"overshoot cooling") and happened to meet the bulletin, which is an 1800 m number. Nothing in the
band temperature is spanning more than the model supports: the 835 m span is large, but
the free air shows the same temperature.

The right height matters more than the rule: at the bulletin altitude (1800 m) the same code
gives 1.23 of the bulletin, and the mid band (2500 m) gives 113 cm against 54. The 0.50 is a base-band
number compared with an 1800 m bulletin.

## 4. All 16 resorts

Ratios are model new snow over the sum of bulletin midpoints (21 to 29 Nov), nearest band to
1800 m, then at 1800 m. "Now" is the current rule. "Hyp" is the hypothesis of section 5.
"Now minus free" is the mean band temperature minus the free-air temperature in precipitation hours.

| resort | band | cell minus band m | now minus free K | now | hyp | now 1800 | hyp 1800 |
|---|---|---|---|---|---|---|---|
| flaine | mid 1585 | 329 | 0.5 | 0.53 | 0.64 | 0.88 | 0.94 |
| avoriaz | mid 1705 | -263 | -0.2 | 0.88 | 0.84 | 0.96 | 0.94 |
| chamonix | mid 2230 | -314 | 0.4 | 1.22 | 1.22 | 0.76 | 0.82 |
| val-disere | base 1559 | 532 | 0.4 | 0.37 | 0.43 | 0.63 | 0.65 |
| tignes | base 1559 | 775 | -0.8 | 0.67 | 0.61 | 0.92 | 0.88 |
| les-arcs | mid 2205 | -153 | 0.3 | 0.81 | 0.79 | 0.53 | 0.53 |
| sainte-foy | mid 2065 | -414 | 0.0 | 0.69 | 0.69 | 0.50 | 0.50 |
| la-rosiere | mid 1845 | 124 | 0.0 | 1.38 | 1.34 | 1.32 | 1.28 |
| val-thorens | base 1726 | 674 | 0.1 | 0.59 | 0.62 | 0.66 | 0.68 |
| meribel | mid 2025 | -173 | -0.1 | 0.68 | 0.67 | 0.52 | 0.52 |
| courchevel | mid 1905 | 158 | -0.2 | 0.65 | 0.62 | 0.57 | 0.55 |
| la-plagne | mid 2140 | 53 | -0.2 | 0.91 | 0.87 | 0.62 | 0.62 |
| alpe-d-huez | mid 2220 | -301 | -0.2 | 1.50 | 1.45 | 1.00 | 0.97 |
| la-grave | base 1457 | 835 | -0.6 | 0.50 | 0.34 | 1.23 | 1.02 |
| les-deux-alpes | base 1284 | 1410 | 1.2 | 0.08 | 0.26 | 0.59 | 0.76 |
| serre-chevalier | mid 1990 | 56 | -0.3 | 0.64 | 0.56 | 0.50 | 0.43 |

Bands more than 500 m below the cell: val-disere, tignes, val-thorens, la-grave, les-deux-alpes
(also the base bands of chamonix, les-arcs, meribel, la-rosiere, alpe-d-huez, not used for the ratio).
The band temperature and the free-air temperature agree within about 1 K at all 16 resorts (largest:
les-deux-alpes +1.2 K, tignes -0.8, la-grave -0.6). So La Grave does not have a temperature problem
the others lack. The pattern it shares (nearest band far below 1800 m and far below the cell, with
a warm sector in the data): tignes and val-disere (both base 1559 m, 241 m under 1800 m), and les-deux-alpes.
La Grave is the one where the old rule happened to be right for the wrong reason.

## 5. Hypothesis (not applied)

HYPOTHESIS: in precipitation hours use the free-air profile temperature at the band height where the
profile reaches it, and the 2 m + 6.5 K/km rule only below the lowest level. Scratch estimate (same
precipitation, humidity, pressure and density; only temperature, wet-bulb and snow fraction change):

| resort, nearest band | now | hypothesis | direction |
|---|---|---|---|
| la-grave | 0.50 | 0.34 | worse (free air is warmer at 1457 m) |
| les-deux-alpes | 0.08 | 0.26 | better, still far below 1 |
| flaine | 0.53 | 0.64 | better |
| val-disere | 0.37 | 0.43 | better |

At 1800 m: la-grave 1.23 to 1.02, les-deux-alpes 0.59 to 0.76. Over the 10 resorts whose nearest band
is below the cell the mean ratio is 0.63 now and 0.63 with the hypothesis: no net gain, and
the rule needs levels under the cell that the code today treats as unreliable.

## 6. Why it was not applied tonight

- The rule would have been picked on 9 days at 16 resorts, of which only one real event: it needs a different period.
- It would not fix La Grave; it would make it worse (0.50 to 0.34). The remaining La Grave gap
  is mostly height (1457 m against an 1800 m bulletin) and a warm sector in the AROME data.
- The Utah stations pulled the other way: there the first check found that interpolating
  through the profile changed the cell temperature by 0 to 0.3 K and did not help, while the
  fixed 6.5 K/km improved bias and MAE at all four sites (and the addendum still shows
  -4.7 to +0.7 K bias after it). Same data, so the fixed lapse has the better record so far,
  though Utah and France differ (HRRR cold bias, 24 to 194 m below the cell).
- Using below-ground pressure levels is itself a design change (spec 3.1 discards them).

## 7. The experiment to run next

- Data: a period not used so far (the next storm cycle, at least 5 snow days per region) plus
  independent observations: Meteo-France daily HNEIGEF/RR at stations near 4 resorts,
  more SNOTEL sites (at least 8) with station-height temperature, and the shadow log.
- Compare, evaluation only, three band-temperature rules at station or bulletin height:
  fixed 6.5 K/km (current), free-air in precipitation hours (this note), moist-adiabatic.
- Metric: precipitation-hour temperature bias and MAE at stations; new-snow ratio against the
  point observation (not the massif bulletin); rain/snow flips near 0 C counted.
- Acceptance: the hypothesis rule is adopted only if its temperature MAE in precipitation hours is
  lower than the fixed lapse at 6 of the 8 SNOTEL sites and the French stations, its mean snow
  ratio moves nearer 1 with no resort worse by more than 0.15, and the Utah result is not worse.
- Also fix the comparison first: score France at the bulletin altitude (1800 m), not the nearest band.
