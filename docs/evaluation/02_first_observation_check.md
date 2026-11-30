# 02. First observation check: model past-10-day numbers vs open observations

Written 2026-11-30. Code: `src/powder_atlas/evaluation/` (run `uv run --group ml python -m
powder_atlas.evaluation.first_check`; it reads only caches and writes the raw tables to
`data/cache/evaluation/tables.md`). Tests: `tests/evaluation/` (offline, synthetic numbers).

**This is a sanity check, not a validation.** It is one 10-day stretch, one weather regime, four
SNOTEL sites, seven French massifs and three Japanese stations. Nothing was tuned, no day or
station was dropped, and with n this small we give ranges and raw tables, not significance.

**Dates covered.** Utah: 2026-11-20 08Z to 2026-11-30 08Z (ten SNOTEL days, 20 to 29 Nov).
France: BRA days 21 to 29 Nov. Japan: nine 09:00 JST snapshots, 22 to 30 Nov. **Late November
2026 had little snow where we looked**: Utah had one storm (20 Nov, about 20 to 28 mm of water)
and one on 28 Nov, with six dry, warm days between (pack depth net change -5 to 0 cm). France had
one large event on 21 to 23 Nov (Mont-Blanc 50 to 80 cm at 1800 m in one day) and was dry from
28 Nov. Hokkaido and Tohoku had snow on 25 and 29 to 30 Nov; Nozawa Onsen (576 m) never held more
than 12 cm. Most of the "days" below are therefore zero against zero.

The model side is the cached blended forecast (`data/cache/forecast/blended/`). Its past hours
are short-range model output, not observations: HRRR for Utah, AROME France for the Alps, JMA MSM
for Japan (checked per resort in the file's `model_by_hour`). The Open-Meteo API was not called.

## 1. What was compared

All model numbers come from the production band code (`snow/bandmet.py`), unchanged.
`band_meteorology` takes any height, so three model variants were run per station:
**nearest band** (as asked); **interpolated** between the two bracketing bands (only if the
nearest band is more than 150 m away); **code at station height** (the method at the station's
own height, evaluation plan section 0). For temperature two baselines were added: raw 2 m
temperature of the cell, and 2 m temperature moved to the station with a fixed 6.5 K/km.
Sign everywhere: **model minus observation**.

Definitions. Temperature: hourly, model hour stamp = observation hour (SNOTEL TOBS, fixed UTC-8
stamps converted to UTC), n = 240 h; "near 0" = hours where the OBSERVED temperature is within +-3 K of
0 C. Precipitation: model `precip_mm` over stamps in (20 Nov 08Z, 30 Nov 08Z] (each stamp is the
preceding hour) vs the rise of the PREC gauge total. Snow water: model `snow_mm` vs the sum of the
positive DAILY changes of WTEQ (daily, so sensor jitter does not add up). New-snow depth: model
sum of `snow_mm / rho_new x 100` vs positive daily changes of SNWD (1 in resolution; settling makes
it a low estimate). Bulk density: days with dSWE >= 5 mm and dHS >= 5 cm, obs = dSWE/dHS, rule =
mass-weighted mean hourly `rho_new`. BRA: day D = 24 h ending 06:00 UTC of D (section 4); ISO0 in Paris
time converted to UTC. AMeDAS: 09:00 JST snapshot (= 00 UTC) vs the 00 UTC stamp and the 24 h before.

"Model input error" = what the weather model gives at its cell (raw 2 m temperature, precipitation).
"Our error" = band interpolation, rain/snow split, density.

## 2. Sources, licences, requests

| Source | Used for | Licence and attribution |
|---|---|---|
| NRCS SNOTEL AWDB REST (`wcc.sc.egov.usda.gov/awdbRestApi`) | Snowbird 766, Atwater 1308, Brighton 366, Mill-D North 628 | US federal public data. "Source: USDA NRCS National Water and Climate Center" |
| Meteo-France BRA XML via `files.data.gouv.fr` | new snow, ISO0, 7 massifs, issues of 23, 28, 29 Nov | Licence Ouverte 2.0. "Source: Meteo-France, BRA bulletins" |
| JMA AMeDAS bosai JSON | Kutchan 16217, Sukayu 31482, Nozawa Onsen 48031 | Public Data License 1.0. "Source: Japan Meteorological Agency" (出典：気象庁ホームページ); numbers are processed by us, not JMA's |

Station choice for Alta: Atwater (1.7 km from the Alta registry point, installed 2022) is the
closest; Brighton (4.6 km) and Mill-D North (9.1 km) are other resorts' sites compared against
Alta's forecast cell because nothing else is near. Alta Central is a manual snow course, not used.

Live requests: **30 of 60** (SNOTEL 2, BRA 17 including one empty listing for 30 Nov, JMA 11
including one 404 for 21 Nov: AMeDAS keeps about 9 days). Open-Meteo: 0. Ledger:
`data/cache/evaluation/requests.jsonl`.

## 3. Utah (SNOTEL), Snowbird and Alta area

Geometry (station elev m; HRRR cell m; nearest band; band minus station m): Snowbird 2795; 3044;
mid 2850; +55. Atwater 2667; 2929; base 2483; -184 (interpolated). Brighton 2679; 2929; base 2483;
-196 (interpolated). Mill-D North 2725; 2929; mid 2905; +180 (interpolated). The stations lie 200
to 260 m BELOW the cell, so band temperatures are extrapolated downward from the surface node.

**Temperature**, hourly, n = 240 (bias / MAE in K; "near 0" = obs within 3 K of 0 C):

| station | variant | bias | MAE | n near 0 | bias near 0 | % of those hours with |err| > 2 K |
|---|---|---|---|---|---|---|
| Snowbird | nearest band | -5.7 | 5.7 | 119 | -6.1 | 97 |
| Snowbird | code at station height | -5.6 | 5.6 | 119 | -6.0 | 93 |
| Snowbird | raw 2 m of cell | -5.9 | 5.9 | 119 | -6.3 | 100 |
| Snowbird | 2 m + 6.5 K/km | -4.3 | 4.3 | 119 | -4.7 | 92 |
| Atwater | nearest band | -3.1 | 3.7 | 105 | -3.4 | 79 |
| Atwater | raw 2 m of cell | -3.1 | 3.1 | 105 | -3.2 | 73 |
| Atwater | 2 m + 6.5 K/km | -1.4 | 1.7 | 105 | -1.5 | 35 |
| Brighton | nearest band | -2.2 | 2.8 | 76 | -2.2 | 57 |
| Brighton | raw 2 m of cell | -2.2 | 2.4 | 76 | -2.4 | 57 |
| Brighton | 2 m + 6.5 K/km | -0.6 | 1.6 | 76 | -0.7 | 29 |
| Mill-D North | nearest band | -3.6 | 3.6 | 111 | -3.7 | 80 |
| Mill-D North | raw 2 m of cell | -3.6 | 3.6 | 111 | -3.7 | 81 |
| Mill-D North | 2 m + 6.5 K/km | -2.3 | 2.3 | 111 | -2.4 | 53 |

("Interpolated bands" and "code at station height" agree within 0.1 K and are omitted for the
Alta-area sites except in `tables.md`.) The time alignment is right (correlation peaks at lag 0 for all
sites, r = 0.89 to 0.92). The cold bias is largest at night (Snowbird -6.8 K 00 to 06 MST, -3.8 K
12 to 18 MST) and the observed daily means were up to +3 C on the dry days 25 to 27 Nov while the
model stayed at -3 to -5 C. Our interpolation changes the cell's 2 m temperature by only +0.0 to
+0.3 K on average, although the stations are 200 to 260 m lower than the cell.

**Totals over the ten days** (nearest band; mm of water, cm):

| station | PREC obs | model P | ratio | dSWE+ obs | model snow | ratio | dHS+ obs | model depth | ratio | net dHS obs |
|---|---|---|---|---|---|---|---|---|---|---|
| Snowbird | 53.3 | 24.5 | 0.46 | 45.7 | 24.5 | 0.54 | 20.3 | 27.3 | 1.35 | -2.5 |
| Atwater | 48.3 | 22.2 | 0.46 | 43.2 | 21.9 | 0.51 | 17.8 | 21.9 | 1.23 | 0.0 |
| Brighton | 50.8 | 22.2 | 0.44 | 30.5 | 21.9 | 0.72 | 20.3 | 21.9 | 1.08 | -5.1 |
| Mill-D North | 20.3 | 22.2 | 1.09 | 20.3 | 22.2 | 1.09 | 7.6 | 25.0 | 3.28 | -5.1 |

Model precipitation of the same cell by source model: HRRR (used) 24.5 (Snowbird cell) or 22.2
(Alta cell) mm; GFS global 22.0; IFS 0.25 degree 13.9. Gauge undercatch in wind means SNOTEL PREC
is itself a low estimate for snow.

Daily, observed / model (mm; "SWE" = pillow change vs model snowfall, in mm of water):

| day (PST) | Snowbird P | Snowbird SWE | Atwater P | Atwater SWE | Brighton P | Brighton SWE | Mill-D P | Mill-D SWE |
|---|---|---|---|---|---|---|---|---|
| 11-20 | 27.9/24.5 | 22.9/24.5 | 17.8/21.4 | 17.8/21.4 | 27.9/21.4 | 12.7/21.4 | 7.6/21.4 | 7.6/21.4 |
| 11-21 | 2.5/0.0 | 2.5/0.0 | 5.1/0.0 | 5.1/0.0 | 2.5/0.0 | 0.0/0.0 | 2.5/0.0 | 0.0/0.0 |
| 11-22 | 0.0/0.0 | 0.0/0.0 | 2.5/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 |
| 11-23 to 11-26 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 |
| 11-27 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 2.5/0.0 | 2.5/0.0 | 2.5/0.0 | 2.5/0.0 |
| 11-28 | 20.3/0.0 | 15.2/0.0 | 22.9/0.8 | 20.3/0.5 | 17.8/0.8 | 15.2/0.5 | 7.6/0.8 | 10.2/0.8 |
| 11-29 | 2.5/0.0 | 5.1/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 | 0.0/0.0 |

Daily new-snow depth change, observed dHS / model fresh depth (cm; observed includes settling):
Snowbird 20 Nov 10.2/27.3, 21 Nov 5.1/0.0, 28 Nov 5.1/0.0; Atwater 10.2/21.6 (20 Nov), 5.1/0.4
(28 Nov); Brighton 10.2/21.6 (20 Nov), 10.2/0.4 (28 Nov); Mill-D North 2.5/24.3 (20 Nov), 5.1/0.7
(28 Nov). All other days: model 0.0, observed 0 or negative (settling or melt, -2.5 to -10 cm).

**Density** (days with dSWE >= 5 mm and dHS >= 5 cm; observed vs rule, kg/m3). 20 Nov: Snowbird
225 vs 90, Atwater 175 vs 99, Brighton 125 vs 99. 28 Nov: Snowbird 300 vs n/a (model had no snow),
Atwater 400 vs 145, Brighton 150 vs 145, Mill-D North 200 vs 121.
Observed values are 125 to 400 kg/m3, far above any new-snow density: one inch depth steps,
thin early-season pack and snow falling onto bare or wet ground make this ratio close to
meaningless here. It is not evidence about the density rule. Seven pairs, two storms.

## 4. French Alps (BRA)

Figures (content is in the tables): `figures/02_utah_temperature_precip.png`, `figures/02_france_new_snow.png`, `figures/02_france_freezing_level.png`.

**Day convention (fixed before comparing).** The BRA does not say what the DATE of a `NEIGE24H`
row covers. We read it as the 24 h ending 06:00 UTC of that date, because in the same bulletin
the 6-hourly rain/snow-limit series shows precipitation before 06:00 of the date and none after
(Mont-Blanc: 50 to 80 cm labelled 23 Nov, precipitation until 24 Nov 00:00). A sensitivity run with
the window starting at 06 UTC of the date is the last column of the massif table. BRA values are
a massif-wide range at 1800 m for all seven massifs; ours is one AROME cell per resort. Only rows
that were past when the bulletin was issued are used: the "last 7 days" (BSH) block and main-block
rows dated up to the issue day. The newest bulletin that holds a day wins (issues of 23, 28 and 29
Nov); the bulletins revised one past value in total (Mont-Blanc 28 Nov, 0 to 1 cm).

Per day, bulletin range (cm) / model at the nearest band, range over the massif's resorts:

| day | Chablais | Mont-Blanc | Haute-Tarentaise | Vanoise | Grandes-Rousses | Oisans | Pelvoux |
|---|---|---|---|---|---|---|---|
| 21 Nov | 15-25 / 2-16 | 25-30 / 44 | 20-30 / 7-25 | 20-30 / 4-17 | 14-20 / 3 | 5-15 / 0-1 | 10-15 / 2 |
| 22 Nov | 2-5 / 1-3 | 5-10 / 4 | 1-5 / 1-6 | 1-5 / 0-5 | 0-0 / 3 | 0-0 / 0-14 | 10-15 / 7 |
| 23 Nov | 30-40 / 15-30 | 50-80 / 84 | 30-50 / 7-72 | 30-40 / 10-37 | 20-40 / 53 | 20-40 / 0-7 | 10-15 / 6 |
| 24 Nov | 5-7 / 1-3 | 5-7 / 3 | 3-10 / 0-4 | 2-5 / 0-2 | 1-2 / 0 | 0-2 / 0 | 0-0 / 0 |
| 25 Nov | 0-3 / 1-3 | 0-0 / 0 | 3-3 / 0-5 | 2-3 / 0-5 | 2-7 / 15 | 2-7 / 0-19 | 20-35 / 20 |
| 26 Nov | 6-7 / 3-7 | 3-4 / 2 | 3-3 / 0-3 | 3-4 / 4-5 | 5-7 / 19 | 6-9 / 0-9 | 10-15 / 16 |
| 27 Nov | 0-2 / 0-2 | 2-3 / 1 | 1-3 / 0-2 | 1-3 / 0-6 | 3-4 / 0 | 1-1 / 0 | 0-0 / 0 |
| 28 Nov | 0-0 / 0 | 1-1 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 |
| 29 Nov | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 | 0-0 / 0 |

Totals 21 to 29 Nov per resort (cm). Ratio = model / bulletin midpoint sum. "At 1800 m" is the
same code run at exactly the bulletin altitude. "Within" = days inside the range +-1 cm.

| resort | massif | nearest band m | band minus 1800 | bulletin sum | model band | ratio | model at 1800 m | ratio | within band | within 1800 m |
|---|---|---|---|---|---|---|---|---|---|---|
| flaine | Chablais | mid 1585 | -215 | 58-89 | 23 | 0.32 | 62 | 0.85 | 4/9 | 7/9 |
| avoriaz | Chablais | mid 1705 | -95 | 58-89 | 65 | 0.88 | 71 | 0.96 | 8/9 | 8/9 |
| chamonix | Mont-Blanc | mid 2230 | +430 | 91-135 | 138 | 1.22 | 80 | 0.71 | 6/9 | 4/9 |
| val-disere | H-Tarentaise | base 1559 | -241 | 61-104 | 16 | 0.19 | 47 | 0.57 | 4/9 | 5/9 |
| tignes | H-Tarentaise | base 1559 | -241 | 61-104 | 58 | 0.71 | 82 | 0.99 | 7/9 | 9/9 |
| les-arcs | H-Tarentaise | mid 2205 | +405 | 61-104 | 67 | 0.82 | 44 | 0.53 | 6/9 | 4/9 |
| sainte-foy | H-Tarentaise | mid 2065 | +265 | 61-104 | 57 | 0.69 | 42 | 0.51 | 5/9 | 4/9 |
| la-rosiere | H-Tarentaise | mid 1845 | +45 | 61-104 | 117 | 1.42 | 113 | 1.36 | 7/9 | 7/9 |
| val-thorens | Vanoise | base 1726 | -74 | 59-90 | 25 | 0.34 | 35 | 0.47 | 5/9 | 5/9 |
| meribel | Vanoise | mid 2025 | +225 | 59-90 | 51 | 0.68 | 38 | 0.51 | 6/9 | 5/9 |
| courchevel | Vanoise | mid 1905 | +105 | 59-90 | 49 | 0.66 | 43 | 0.58 | 4/9 | 5/9 |
| la-plagne | Vanoise | mid 2140 | +340 | 59-90 | 69 | 0.92 | 48 | 0.64 | 6/9 | 5/9 |
| alpe-d-huez | Gr-Rousses | mid 2220 | +420 | 45-80 | 94 | 1.51 | 64 | 1.02 | 3/9 | 5/9 |
| la-grave | Oisans | base 1457 | -343 | 34-74 | 51 | 0.94 | 84 | 1.56 | 5/9 | 6/9 |
| les-deux-alpes | Oisans | base 1284 | -516 | 34-74 | 0 | 0.00 | 1 | 0.02 | 5/9 | 5/9 |
| serre-chevalier | Pelvoux | mid 1990 | +190 | 60-95 | 51 | 0.66 | 44 | 0.57 | 6/9 | 5/9 |

Per massif (resort mean, cm; the last column uses the alternative day window):

| massif | resorts | bulletin midpoint sum | model band | ratio | model 1800 m | ratio | ratio, window B |
|---|---|---|---|---|---|---|---|
| Chablais | 2 | 74 | 44 | 0.60 | 67 | 0.91 | 0.47 |
| Mont-Blanc | 1 | 113 | 138 | 1.22 | 80 | 0.71 | 0.83 |
| Haute-Tarentaise | 5 | 82 | 63 | 0.76 | 65 | 0.79 | 0.55 |
| Vanoise | 4 | 74 | 49 | 0.65 | 41 | 0.55 | 0.52 |
| Grandes-Rousses | 1 | 62 | 94 | 1.51 | 64 | 1.02 | 1.45 |
| Oisans | 2 | 54 | 26 | 0.47 | 43 | 0.79 | 0.46 |
| Pelvoux | 1 | 78 | 51 | 0.66 | 44 | 0.57 | 0.63 |

Summed over all 16 resorts the model gives about 0.76 (nearest band) and 0.74 (at 1800 m) of the
bulletin midpoints, with single resorts from 0.00 to 1.56. Most of the total comes from the 21 to
23 Nov event, so this says little about small snowfalls.

**Freezing level**, bulletin ISO0 (n = 40 six-hourly stamps, 22 to 28 Nov) vs model derived value
(m, model minus bulletin). "Clamped" = the model column is entirely at or below 0 C, so the model
reports the cell height (documented convention). Bias is only meaningful where a real crossing
exists; for clamped hours the right test is whether the bulletin freezing level is above the
reported cell height ("contradiction", counted when it is more than 300 m higher).

Per resort (n = 40 each; bias / MAE all hours; clamped hours; contradictions; real crossings;
bias / MAE there): flaine 245/275; 23; 0; 17; 181/232. avoriaz -19/126; 11; 2; 29; 27/113. chamonix
141/209; 23; 1; 17; 58/163. val-disere 56/347; 32; 6; 8; -96/240. tignes 253/459; 38; 3; 2;
-329/329. les-arcs 22/335; 33; 7; 7; -49/202. sainte-foy -41/135; 14; 0; 26; -21/142. la-rosiere
30/233; 28; 2; 12; -161/255. val-thorens 339/491; 37; 3; 3; -184/184. meribel 93/160; 18; 0; 22;
53/167. courchevel 52/352; 32; 6; 8; -92/222. la-plagne 137/410; 37; 8; 3; -226/226. alpe-d-huez
101/190; 22; 0; 18; 24/182. la-grave 227/437; 38; 7; 2; 49/49. les-deux-alpes 611/651; 37; 1; 3;
-16/40. serre-chevalier 48/258; 25; 2; 15; -83/235.

Where the model finds a crossing, the MAE is 110 to 330 m at 14 of 16 resorts (40 to 49 m at the two
Oisans resorts, which have only 2 or 3 crossings; signs both ways). The model reports "at the ground" in 11 to 38 of 40 hours, most often at resorts whose
cell sits high (les-deux-alpes cell 2694 m, 37 of 40 hours).

## 5. Japan (AMeDAS), qualitative

Nine instantaneous 09:00 JST pairs per station, so temperature statistics are only indicative.
Valley stations: elevation difference to the compared band is given; MSM cells are 5 km.

| station | elev m | resort, band | band minus station | MSM cell m | T bias / MAE, band | T bias / MAE, station height | obs snow24h sum | model fresh depth sum | obs precip24h sum | model P sum |
|---|---|---|---|---|---|---|---|---|---|---|
| Kutchan | 176 | niseko-united, base 257 | +81 | 359 | -0.5 / 1.4 | -0.1 / 1.5 | 36 | 34 | 70 | 77 |
| Sukayu | 890 | hakkoda, mid 995 | +105 | 686 | -0.5 / 0.8 | +0.1 / 0.5 | 66 | 86 | 118 | 115 |
| Nozawa Onsen | 576 | nozawa-onsen, base 565 | -11 | 1007 | +5.2 / 5.2 | +5.1 / 5.1 | 20 | 6 | 82 | 87 |

Daily, observed / model (T in C at 09:00 JST; snow24h obs cm / model fresh depth cm over the
preceding 24 h; precip24h obs mm / model mm):

| 09:00 JST | Kutchan T | snow | precip | Sukayu T | snow | precip | Nozawa T | snow | precip |
|---|---|---|---|---|---|---|---|---|---|
| 11-22 | -0.6/-0.5 | 3/5.0 | 1.5/5.1 | -3.4/-4.7 | 0/0.8 | 0.0/0.7 | 1.4/3.0 | 0/0.7 | 0.0/1.4 |
| 11-23 | 2.9/-0.4 | 0/0.0 | 0.0/0.0 | -1.0/-2.2 | 2/8.6 | 2.5/8.3 | -1.5/5.6 | 0/0.1 | 6.0/2.0 |
| 11-24 | 5.7/6.5 | 0/0.0 | 16.5/19.8 | 3.2/3.6 | 1/0.0 | 1.5/1.1 | 7.9/11.8 | 0/0.0 | 0.0/0.0 |
| 11-25 | -4.1/-4.6 | 9/8.1 | 7.5/8.2 | -7.2/-7.8 | 21/46.3 | 40.0/52.8 | 0.5/2.7 | 4/2.6 | 10.5/19.2 |
| 11-26 | 3.8/3.5 | 10/15.0 | 12.0/20.7 | 0.6/1.3 | 6/11.4 | 12.0/17.3 | 0.0/9.1 | 0/0.0 | 0.0/1.1 |
| 11-27 | 1.0/1.7 | 0/0.0 | 0.0/3.0 | 5.5/4.9 | 0/0.3 | 1.5/4.3 | 3.1/12.3 | 0/0.0 | 0.0/0.0 |
| 11-28 | 6.0/8.7 | 1/0.1 | 17.5/14.5 | 8.0/7.9 | 0/0.0 | 6.0/0.7 | 9.0/9.9 | 0/0.0 | 4.0/7.4 |
| 11-29 | -3.3/-3.8 | 11/1.6 | 12.0/2.0 | -5.4/-6.6 | 18/7.1 | 43.0/19.9 | 0.0/2.0 | 8/1.6 | 51.5/48.4 |
| 11-30 | 2.9/-1.2 | 2/3.9 | 2.5/3.7 | 0.6/-0.3 | 18/11.6 | 12.0/10.2 | -3.0/8.0 | 8/1.3 | 9.5/7.7 |

JMA `snow24h` carries quality flag 4 on several days (25, 26, 29 Nov at all stations); we did
not find its meaning in this study and used the values as published. `snow24h` comes from the
settled depth sensor, so it reads low next to fresh depth. AMeDAS precipitation is a heated gauge
and undercatches snow.

## 6. What this suggests (careful wording)

- **Precipitation at altitude.** In Utah the model total was 0.44 to 0.46 of the gauge at three of
  four sites, but this is one missed event, not a systematic factor: on 20 Nov, the one storm the
  model had, its amount was 0.9, 1.2, 0.8 and 2.8 times the gauge at the four sites. On 28 Nov
  the HRRR cell had 0.0 mm (Snowbird) and 0.8 mm (Alta) while SNOTEL got 8 to 23 mm and the
  other two models in the file had 5 to 6 mm: an input miss, upstream of our code. In France and
  Japan there is no sign of a consistent under-prediction at altitude in this window: about 0.75
  overall in the Alps (spread 0 to 1.5), about 1.0 to 1.1 against heated AMeDAS gauges.
- **Temperature.** Utah: strong cold bias at every site (-2.2 to -5.7 K), worst at night and in
  the sunny dry days, so this looks mostly like input error at the HRRR cell (raw 2 m is -2.2 to
  -5.9 K). Sensor heating of TOBS in sun is a possible contributor; we did not check it. Our
  interpolation to the station height did not help: it changed the cell's temperature by 0 to
  0.3 K on average, whereas a fixed 6.5 K/km lapse improved bias and MAE at all four sites (MAE 1.6
  to 4.3 against 2.8 to 5.7). Four sites, one regime: a signal to follow up, not a result. Japan
  at 09:00 JST: within about 1 K at Kutchan and Sukayu; 5 K warm at Nozawa Onsen, whose station
  sits 431 m below its MSM cell in a valley at 09:00 (cold-air pool is a plausible cause, not tested).
- **Rain/snow split.** No flips could be tested in Utah (no warm rain day with precipitation). In
  Japan the split went the right way on the clear cases: 24 Nov and 28 Nov at Kutchan (warm, 16.5
  and 17.5 mm observed; model 19.8 and 14.5 mm, almost all rain; depth fell from 21 to 5 cm) and
  25 Nov, -4 C, model snow. The doubtful case is 29 Nov at Nozawa Onsen (0 C, 51.5 mm observed,
  8 cm of depth): the model put 3 of 48 mm into snow. Near 0 C the split is the weak point, and
  our temperature errors there are 1 to 6 K.
- **Below-cell extrapolation costs snow.** Where the nearest band is far below the model cell
  height, snow was lost: les-deux-alpes (cell 2694 m, band 516 m below 1800 m) got 0 cm of snow
  against 34 to 74 cm; val-disere (-241 m) 0.19; flaine (-215 m) 0.32. During les-deux-alpes's
  precipitation hours the implied lapse from cell to 1800 m averaged 9.1 K/km (53 % of hours at the
  -9.8 K/km clamp), putting 1800 m at +5 C against the cell's -3 C. The same code gave 0.85 for
  flaine at 1800 m but only 0.02 for les-deux-alpes, so the pattern depends on the cell height.
  This is "our error" (extrapolation, rain/snow split), on top of whatever the AROME cell does.
- **Density.** The rule density was 90 to 145 kg/m3 against 125 to 400 observed by increments;
  not a usable check (section 3).
- **Freezing level.** Where the model finds a crossing, it is typically 110 to 330 m off. At
  resorts with a high cell the "all cold" convention returns the cell height in most hours and
  contradicts the bulletin in 1 to 8 hours per resort.

## 7. What we could not check

- Density against anything sound (SLF EnviDat HN/HNW, Meteo-France HNEIGEF + RR not used here).
- Forecast skill by lead time: all numbers are past hours of short-range runs.
- Wind, the band wind weights, `rain_snow_line_near`, surface classes, crust flags, the score.
- Settling and old-snow state (no cohort model was run; Utah pack depth fell 0 to 5 cm net).
- Raw HRRR for 22 to 30 Nov: whether the zero precipitation is the model or the Open-Meteo feed
  (the raw cached JSON also has 0.0, not null, so our blend is faithful to it).
- BRA values are bulletin estimates, not measurements; the day window is inferred.
- AMeDAS hourly or daily extremes (only nine daily snapshots; the server keeps about 9 days).
- Gauge undercatch correction, sensor heating of SNOTEL TOBS.

## 8. Next checks, in order

1. Start the daily shadow log (evaluation plan 6) so forecast-time numbers, not past hours, can be
   scored later; log AMeDAS 09:00 JST maps now, because JMA drops them after about 9 days.
2. Settle the HRRR precipitation question: compare cached raw HRRR, GFS and IFS precipitation for
   28 Nov with the gauges at 4 Utah sites; if HRRR past hours can be zero while others see
   rain, add a cross-model sanity flag. No new Open-Meteo requests until the lead approves budget.
3. Test below-cell temperature extrapolation properly: rerun section 3 and the les-deux-alpes case
   with a 6.5 K/km and a moist-adiabatic alternative (evaluation only, no parameter change) on
   more SNOTEL sites and winters, using station-height reports as in plan section 2.
4. Meteo-France daily CSVs (HNEIGEF, RR) at stations near resorts, to replace the bulletin
   estimate with point observations and to give a real French density proxy.
5. Repeat this whole check after the next storm cycle (more than 5 snow days per region), then
   report ratios with ranges.

## Addendum: the same check after the first fixes (2026-11-30, evening)

Same command (`uv run --group ml python -m powder_atlas.evaluation.first_check`), same caches, same
stations, days and definitions; no code under `src/powder_atlas/evaluation/` was changed. Observation
caches were all present; no station was skipped. Only the model side changed.

**What changed in the model between the two runs** (`docs/design/02_powder_quality_model.md`,
"Amended 2026-11-30 (first check)", 3.2 and 3.8, plus the code-review and M-series amendments):

- Bands below the model grid cell: 2 m temperature plus a fixed -6.5 K/km (was a slope from the
  surface node and first level, clamped at -9.8 K/km).
- Freezing level with no crossing in the column: extrapolated below the cell with the same 6.5 K/km
  rule (was the cell height).
- Missing-data fallbacks (profile fallback, no gap poisoning later hours) and the cleaned radiation
  term (net longwave). These do not enter the temperature, precipitation or freezing-level numbers
  below, except possibly through fallback hours.

**Window overlap.** The blended cache of all 36 resorts now runs 2026-11-20 00Z to 2026-12-07 23Z,
so it still starts before every observation day of the first check. **Days kept: all. Days dropped:
0** (Utah 10 of 10, France BRA 9 of 9 and 40 of 40 ISO0 stamps, Japan 9 of 9). The comparison is the
same days; the only difference is the model code (and the refetched cache).

| quantity | before | after | verdict |
|---|---|---|---|
| Snowbird T bias / MAE, nearest band (K) | -5.7 / 5.7 | -4.7 / 4.7 | improved |
| Snowbird T bias / MAE, code at station height | -5.6 / 5.6 | -4.3 / 4.3 | improved |
| Atwater T bias / MAE, nearest band | -3.1 / 3.7 | -0.2 / 1.3 | improved |
| Atwater T bias / MAE, station height | not in the note (interpolated about equal to nearest) | -1.4 / 1.7 | not comparable: not recorded before |
| Brighton T bias / MAE, nearest band | -2.2 / 2.8 | +0.7 / 1.7 | improved (MAE and |bias|) |
| Brighton T bias / MAE, station height | not in the note | -0.6 / 1.6 | not comparable: not recorded before |
| Mill-D North T bias / MAE, nearest band | -3.6 / 3.6 | -3.4 / 3.4 | unchanged (nearest band is above the cell cut) |
| Mill-D North T bias / MAE, station height | not in the note | -2.3 / 2.3 | not comparable: not recorded before |
| Precipitation, model / gauge: Snowbird, Atwater, Brighton, Mill-D | 0.46, 0.46, 0.44, 1.09 | 0.46, 0.46, 0.44, 1.09 | unchanged |
| Snow water, model / pillow: Snowbird, Atwater, Brighton, Mill-D | 0.54, 0.51, 0.72, 1.09 | 0.54, 0.51, 0.72, 1.09 | unchanged |
| France new snow, resort-mean ratio, nearest band (16 resorts) | 0.76 | 0.76 | unchanged |
| France new snow, resort-mean ratio, at 1800 m | 0.74 | 0.76 | unchanged |
| Les Deux Alpes new snow 21-29 Nov, nearest band (bulletin 34-74 cm) | 0 cm, ratio 0.00 | 4 cm, ratio 0.08 | improved (still far too low) |
| Les Deux Alpes new snow, at 1800 m | 1 cm, 0.02 | 32 cm, 0.59 | improved |
| Les Deux Alpes 21-23 Nov event, model at nearest band, Oisans range (bulletin 5-15, 0-0, 20-40 cm) | 0-1, 0-14, 0-7 | 1-3, 0-1, 3-8 | improved on the event days, still far below the bulletin |
| Other resorts below the cell, ratio at nearest band: val-disere, flaine, val-thorens, la-grave | 0.19, 0.32, 0.34, 0.94 | 0.37, 0.53, 0.59, 0.50 | improved at three, worse at la-grave (overshoot cooling) |
| Alpe d'Huez, Chamonix (bands above the cell cut) | 1.51, 1.22 | 1.50, 1.22 | unchanged |
| Freezing level, MAE averaged over the 16 resorts (m) | 317 | 368 | worse |
| Freezing level, resorts with lower MAE after / about equal / higher | | 2 / 3 / 11 | worse at 11 of 16 (largest: la-plagne 410 to 570, tignes 459 to 631, val-disere 347 to 501) |
| Les Deux Alpes freezing level bias / MAE (m) | +611 / 651 | -149 / 300 | improved |
| Freezing level: hours the model puts the level at the ground (clamped) | 448 of 640 (70 %) | 2 of 640 (0.3 %) | improved (by construction of the fix) |
| Freezing level: hours with a reported level (derived value, not null) | 640 of 640 | 640 of 640 | unchanged |
| Freezing level: contradictions with the bulletin in clamped hours (1 to 8 per resort before) | 48 over 12 resorts | 1 | improved |
| Japan T bias / MAE, band: Kutchan, Sukayu, Nozawa Onsen (K) | -0.5/1.4, -0.5/0.8, +5.2/5.2 | -0.4/1.5, -0.5/0.8, +5.1/5.1 | unchanged |
| Japan T bias / MAE, station height: same three | -0.1/1.5, +0.1/0.5, +5.1/5.1 | +0.1/1.5, +0.1/0.5, +5.0/5.0 | unchanged |

Notes on the table. "Reports a level at all" is 100 % both times because the model has always
reported a derived value (the cell height before, a lower height now); the share that matters is
the clamped one. The freezing-level MAE got worse in the bias sense: with the old "cell height"
convention many hours were close to the bulletin by accident when the bulletin level was near the
cell; the extrapolated level now sits 100 to 600 m too LOW at resorts with a warm bulletin level
(biases are now negative at 15 of 16 resorts, to -620 m at tignes). That is a real, unflattering
change, not noise: on this stretch the 6.5 K/km extrapolation puts the 0 C level too low. The
Mill-D North nearest band lies only 24 m below the cell, so the fixed lapse barely touched it (Snowbird's mid band is 194 m below the cell; we did not separate the lapse from the other fixes). The Japan values
did not move beyond 0.1 K, and the Nozawa Onsen 5 K warm bias in the valley is untouched. The
small shifts (0.1 mm to 0.01 in ratio) in Utah precipitation and French ratios come from the refetched cache or the other fixes; we did not separate them.

**What this does and does not show.** It is the same quiet, mostly dry stretch, so the numbers are
the same few events (one Utah storm, one French event, a few Japanese snow days) and cannot show
that the fixes generalise. The below-cell lapse and the freezing-level extrapolation were chosen
because of this very check, so this check cannot validate them: improvement at Atwater, Brighton and
Les Deux Alpes is what they were built to produce, and the worse freezing-level MAE at 11 of 16
resorts is the cost we can see; both need a different period and independent observations. Precipitation at altitude is untouched by
these fixes (Utah totals are still 0.44 to 0.46 of the gauge at three sites, caused by the missing
28 Nov HRRR storm upstream of our code), so the one unresolved large error in the first check is
still unresolved.

**Second freezing-level change (2026-11-30, free-air start).** In the below-the-cell case the
extrapolation now starts from the lowest valid pressure level at least 50 m above ground instead of
the 2 m temperature (2 m over snow sits in an inversion; the bulletin level is a free-air quantity).

| Freezing level, 16 French resorts, 640 hours | before today | after first change | after this change |
|---|---|---|---|
| Mean MAE over resorts (m) | 317 | 368 | 164 |
| Resorts worse than after the first change | n/a | n/a | 0 of 16 |
| Resorts with negative bias (model too low) | not recorded | 15 of 16 | 3 of 16 |
| Hours at the ground (clamped) | 448 | 2 | 0 |

All three acceptance criteria were met (MAE below 317, worse at no more than 4 resorts, ground under 5 %).
A rule chosen on these 9 days still needs a different period to be validated.

