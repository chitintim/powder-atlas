# 06. Second observation check: an out-of-sample test of the 30 Nov rules

Written 2026-12-21. Code: `src/powder_atlas/evaluation/second_check.py` (re-run offline with
`uv run --group ml python -m powder_atlas.evaluation.second_check --end 2026-12-21`; `--fetch` allows
the missing requests, budget 90). The raw tables are written to `data/cache/evaluation/2026-12-21/tables.md`.
Tests of the new pure helpers: `tests/evaluation/test_second_check_helpers.py` (offline, synthetic).

**What this is.** Several model rules were changed on 30 Nov because of the first check
(`02_first_observation_check.md`), so that check could not test them. This one runs the same
definitions on a later stretch the rules never saw, with the model code unchanged since 30 Nov
(the only commits since are front end). Nothing was tuned, no day or station was dropped. **It is
still a short period, mostly quiet in the French Alps and Utah, and it is not a validation of the
powder score**: the score has no ground truth (section 9 is only a sanity read).

## 1. Dates and weather actually covered

| region | window | what happened |
|---|---|---|
| Utah | 2026-12-11 08Z to 2026-12-21 06Z: nine full SNOTEL days and a 22 h partial one | storms 11-12 Dec (gauge 7.6 to 25.4 mm) and 14-15 Dec (5 to 13 mm); cold, -12 to -14 C daily means on 12-13 Dec; dry and warming from 16 Dec, daily mean +2 to +4.5 C on 19-20 Dec. Pack net change at the four stations: 0 to +15 cm |
| French Alps | BRA days 12 to 18 Dec (7 days), 32 six-hourly freezing-level stamps per resort | two small events: 12 Dec (bulletin 1-5 cm) and 14 Dec (1-10 cm), then dry; 18 Dec 5-10 cm only at Pelvoux. Largest bulletin sum at a resort over the seven days: 8-15 cm. The big event of 10-11 Dec (bulletin 15-30 cm at Haute-Tarentaise on the 11th) is mostly outside the window (the cached forecasts start 11 Dec 00Z). The storm of 19-21 Dec is after the newest bulletin the feed has (issue of 18 Dec) |
| Japan | ten 09:00 JST snapshots, 12 to 21 Dec | warm and wet to 18 Dec (rain at Nagano valley stations, a rain-to-snow day on 18 Dec in Hokkaido and Tohoku), then a cold snowy spell 19 to 21 Dec (daily snow24h 4 to 19 cm) |

Differences from the first check (all forced by the data): ten full SNOTEL days became nine plus a 22 h partial day; BRA days 7
instead of 9 and 32 ISO0 stamps per resort instead of 40; two bulletin issues (14 and 18 Dec; no
past value was revised between them); five JMA stations instead of three. The BRA day convention
(24 h ending 06:00 UTC of the date), the SNOTEL day (08Z to 08Z), the 09:00 JST snapshot, all
variants (nearest band, interpolated, code at station or bulletin height) and the sign (model minus
observation) are unchanged. "At 1800 m" is the production code run at exactly the bulletin altitude.
The model side is the cached blended forecast (past hours are HRRR for Utah, AROME for France, MSM
for Japan, as in the first check). The Open-Meteo API was not called.

## 2. Sources and requests

| Source | Used for | Licence, attribution |
|---|---|---|
| NRCS SNOTEL AWDB REST | Snowbird 766, Atwater 1308, Brighton 366, Mill-D North 628 (hourly) | US federal public data. "Source: USDA NRCS National Water and Climate Center" |
| Meteo-France BRA XML, files.data.gouv.fr | 7 massifs, issues of 14 and 18 Dec | Licence Ouverte 2.0. "Source: Meteo-France, BRA bulletins" |
| JMA AMeDAS bosai JSON | Kutchan 16217, Sukayu 31482, Nozawa Onsen 48031, plus Hakuba 48141 (701 m) and Kimobetsu 16286 (263 m) | Public Data License 1.0. "Source: Japan Meteorological Agency"; numbers processed by us |

Hakuba (3.9 km from Hakuba resort, base 751 m) and Kimobetsu (7.5 km from Rusutsu, base 422 m)
were found in the station table as the nearest stations that report snow depth. **31 live requests
of 90** (SNOTEL 2; BRA 4 listings of which 2 were empty, plus 14 bulletins; JMA table 1 and 10 maps);
the ledger is `data/cache/evaluation/2026-12-21/requests.jsonl`. User-Agent
`powder-atlas/0.1 (open-source research)`, at least 1.2 s between requests, no failures.

**Forecast archive.** `data/archive/` holds three runs of 30 Nov and one of today. A 30 Nov run reaches
about a week ahead, before any observation held here, so lead-time skill cannot be computed. All
numbers below are past hours of short-range runs, as in the first check.

## 3. Utah (SNOTEL)

Geometry: the HRRR cell (3044 m at Snowbird, 2929 m at the Alta cell) is 204 to 262 m above every
station, so station-height temperatures come from the fixed lapse rule below the cell. At these
stations the "2 m + 6.5 K/km" baseline is the same number as the code at station height.

Temperature, hourly, n = 238 (bias / MAE, K; model minus observation):

| station (elev) | nearest band | code at station height | raw 2 m of cell | near 0 C (obs within 3 K): n; band bias / MAE; station-height bias / MAE |
|---|---|---|---|---|
| Snowbird (2795) | -4.7 / 4.7 | -4.3 / 4.3 | -5.9 / 5.9 | 67; -6.0 / 6.0; -5.7 / 5.7 |
| Atwater (2667) | -0.4 / 1.6 | -1.6 / 2.0 | -3.3 / 3.4 | 52; -2.2 / 2.8; -3.4 / 3.7 |
| Brighton (2679) | -0.2 / 1.7 | -1.4 / 2.1 | -3.1 / 3.2 | 55; -1.6 / 2.2; -2.8 / 2.9 |
| Mill-D North (2725) | -3.5 / 3.6 | -2.3 / 2.6 | -3.7 / 3.7 | 58; -5.0 / 5.0; -3.8 / 3.9 |

First check after the fixes, station height, for comparison: -4.3, -1.4, -0.6, -2.3 K bias. The
cold bias is the same size, and still worst near 0 C (the hours that decide rain or snow).

Totals (nearest band; mm of water, cm; ratio = model / observation):

| station | gauge PREC | model P | ratio | pillow dSWE+ | model snow | ratio | dHS+ obs | model fresh depth | ratio |
|---|---|---|---|---|---|---|---|---|---|
| Snowbird | 43.2 | 18.3 | 0.42 | 48.3 | 18.3 | 0.38 | 40.6 | 24.9 | 0.61 |
| Atwater | 55.9 | 16.1 | 0.29 | 58.4 | 16.1 | 0.28 | 45.7 | 19.9 | 0.44 |
| Brighton | 20.3 | 16.1 | 0.79 | 25.4 | 16.1 | 0.63 | 17.8 | 19.9 | 1.12 |
| Mill-D North | 33.0 | 16.1 | 0.49 | 25.4 | 16.1 | 0.63 | 25.4 | 22.1 | 0.87 |

Per storm day (gauge rise of at least 5 mm, 13 station-days): the model gave **46.8 mm against 124.5 mm,
ratio 0.38**. By day: 11 Dec 0.64; 12 Dec 0.14 to 0.35 (4.4 and 3.6 mm against 10 to 25 mm); **14 Dec
0.00 at all three stations that had at least 5 mm (model 0.0 mm, gauges 5.1 to 12.7 mm); 13 Dec 0.00**;
15 Dec 1.00 to 1.50 (the one storm the model caught). By source model at the cell, Snowbird, whole window:
HRRR (used) 18.3, GFS global 32.3, IFS 17.6 mm against the gauge 43.2. On 13 and 14 Dec HRRR gives 0.0 mm
while GFS gives 2.4 and 4.4 mm and IFS 1.7 and 1.6 mm. This is the same pattern as 28 Nov in the first
check and sits upstream of our rules (section 10, point 1).

Implied density, days with dSWE of at least 5 mm and dHS of at least 5 cm (9 station-days, 8 with a model
value): observed 33 to 250 kg/m3 (thin new snow on settled pack, 1-inch depth steps); the rule blend
gave 62 to 88. Pooled error of the rule: MAE 39, bias -22; of a constant 100: MAE 42, bias +4. No
difference worth reading. Note one oddity not caused by the model: Snowbird's pillow fell 22.9 mm in the
partial last day (daily mean +4.5 C, no precipitation), a melt or sensor event.

## 4. French Alps (BRA)

Per day, bulletin range (cm) / model at the nearest band (range over the massif's resorts):

| day | Chablais | Mont-Blanc | Haute-Tarentaise | Vanoise | Grandes-Rousses | Oisans | Pelvoux |
|---|---|---|---|---|---|---|---|
| 12 Dec | 3-5 / 6-14 | 2-3 / 4 | 1-3 / 0-5 | 1-5 / 1-9 | 2-3 / 0 | 0-1 / 0 | 0-0 / 0 |
| 14 Dec | 5-10 / 2-7 | 3-7 / 5 | 1-3 / 1-9 | 2-4 / 2-3 | 0-2 / 1 | 0-1 / 0 | 0-1 / 0 |
| 18 Dec | 0-0 / 0 | 0-0 / 0 | 0-2 / 0 | 0-1 / 0 | 0-1 / 0 | 0-5 / 0 | 5-10 / 3 |

13, 15, 16 and 17 Dec: bulletin 0-0 and model 0 everywhere. Summed over the 16 resorts: 12 Dec
bulletin midpoints 36 cm, model 50 (1.39); 14 Dec 44 and 46 (1.04); 18 Dec 20 and 3 (0.17).

Totals 12 to 18 Dec (cm; ratio = model / bulletin midpoint sum; "within" = days inside the range +-1 cm).
**The totals are 2 to 15 cm, so a single centimetre moves a ratio by 0.1 to 0.5; read the ratios as noise
at small resorts.**

| resort | nearest band m | cell m | vs cell | bulletin sum | band | ratio | at 1800 m | ratio | within band / 1800 m |
|---|---|---|---|---|---|---|---|---|---|
| flaine | mid 1585 | 1914 | below | 8-15 | 9 | 0.77 | 15 | 1.30 | 5 / 6 of 7 |
| avoriaz | mid 1705 | 1442 | above | 8-15 | 21 | 1.86 | 23 | 1.97 | 6 / 6 |
| chamonix | mid 2230 | 1916 | above | 5-10 | 9 | 1.23 | 7 | 0.91 | 6 / 7 |
| val-disere | base 1559 | 2091 | below | 2-8 | 2 | 0.41 | 3 | 0.57 | 7 / 7 |
| tignes | base 1559 | 2334 | below | 2-8 | 8 | 1.65 | 10 | 2.00 | 6 / 6 |
| les-arcs | mid 2205 | 2052 | above | 2-8 | 2 | 0.34 | 1 | 0.25 | 7 / 7 |
| sainte-foy | mid 2065 | 1651 | above | 2-8 | 1 | 0.27 | 1 | 0.24 | 7 / 7 |
| la-rosiere | mid 1845 | 1969 | below | 2-8 | 15 | 2.95 | 14 | 2.85 | 5 / 5 |
| val-thorens | base 1726 | 2400 | below | 3-10 | 13 | 2.01 | 14 | 2.16 | 6 / 6 |
| meribel | mid 2025 | 1852 | above | 3-10 | 7 | 1.06 | 6 | 0.95 | 7 / 7 |
| courchevel | mid 1905 | 2063 | below | 3-10 | 5 | 0.73 | 4 | 0.67 | 7 / 7 |
| la-plagne | mid 2140 | 2193 | below | 3-10 | 3 | 0.53 | 3 | 0.43 | 7 / 7 |
| alpe-d-huez | mid 2220 | 1919 | above | 2-6 | 1 | 0.16 | 0 | 0.12 | 6 / 6 |
| la-grave | base 1457 | 2292 | below | 0-7 | 0 | 0.07 | 0 | 0.09 | 7 / 7 |
| les-deux-alpes | base 1284 | 2694 | below | 0-7 | 0 | 0.00 | 0 | 0.05 | 7 / 7 |
| serre-chevalier | mid 1990 | 2046 | below | 5-11 | 3 | 0.36 | 2 | 0.29 | 6 / 6 |

Pooled over the 16 resorts: **0.99 at the nearest band, 1.04 at 1800 m** (first check after fixes:
0.76 and 0.76); mean of resort ratios 0.90 and 0.93, median 0.63 and 0.62, range 0.00 to 2.95. The pooled
figure is carried by two days of 36 and 44 cm in total. The clearest French misses are over-snow at
la-rosiere, val-thorens and tignes (1.65 to 2.95, 5 to 8 cm more than the bulletin on 12 Dec) and the
under-snow of 18 Dec.

**Freezing level**, bulletin ISO0 against the model, three rules (m, model minus bulletin, 32 stamps
per resort; "cold" = the whole model column is at or below 0 C, so the rule's extension below the cell is
used; this was 296 of 512 stamps, 58 %). The two earlier rules are computed only in the evaluation code
(`second_check.freezing_level_rules`), by replacing the value in the cold-column hours:

| resort | current MAE | 2 m start MAE | cell height MAE | | resort | current MAE | 2 m start MAE | cell height MAE |
|---|---|---|---|---|---|---|---|---|
| flaine | 163 | 205 | 249 | | val-thorens | 173 | 332 | 438 |
| avoriaz | 114 | 177 | 132 | | meribel | 111 | 226 | 160 |
| chamonix | 176 | 180 | 244 | | courchevel | 171 | 377 | 300 |
| val-disere | 164 | 436 | 315 | | la-plagne | 188 | 498 | 371 |
| tignes | 169 | 558 | 445 | | alpe-d-huez | 220 | 272 | 230 |
| les-arcs | 205 | 298 | 288 | | la-grave | 219 | 561 | 401 |
| sainte-foy | 131 | 307 | 170 | | les-deux-alpes | 258 | 215 | 611 |
| la-rosiere | 221 | 350 | 242 | | serre-chevalier | 141 | 265 | 237 |

| rule | mean MAE over resorts | mean bias | pooled MAE, cold stamps (n 296) | pooled MAE, crossing stamps (n 216) | resorts where current is better / equal / worse |
|---|---|---|---|---|---|
| current (free-air start) | **177** | +67 | 194 (bias +110) | 152 (bias +8) | |
| 2 m start (first change, 30 Nov) | 329 | -232 | 457 (bias -407) | 152 | 14 / 1 / 1 |
| cell height (before 30 Nov) | 302 | +136 | 412 (bias +230) | 152 | 15 / 1 / 0 |

First period, same three rules: 164 (current), 368 (2 m), 317 (cell). The current rule's error rose by 13 m
on new data while the two others stayed where they were (329 against 368, 302 against 317).

The rain/snow line comparison is in section 7; the weather model's own snow depth against the bulletin depth tables
is in section 10 (point 6).

## 5. Japan (AMeDAS), qualitative

Ten 09:00 JST pairs per station (instantaneous temperature, so indicative only). Band minus station
elevation is given because the stations sit in valleys.

| station | elev m | resort, band | band minus station m | T bias / MAE, band | T bias / MAE, station height | obs snow24h sum cm | model fresh depth sum cm | obs precip24h sum mm | model P sum mm |
|---|---|---|---|---|---|---|---|---|---|
| Kutchan | 176 | niseko-united base 257 | +81 | -0.2 / 1.1 | +0.4 / 1.1 | 52 | 38 | 44 | 43 |
| Sukayu | 889 | hakkoda mid 995 | +106 | -0.7 / 1.1 | -0.1 / 0.5 | 48 | 51 | 41 | 62 |
| Nozawa Onsen | 576 | nozawa-onsen base 565 | -11 | +1.7 / 2.4 | +1.6 / 2.4 | 8 | 16 | 14 | 46 |
| Hakuba | 701 | hakuba base 751 | +50 | +0.6 / 1.7 | +0.9 / 1.8 | 19 | 21 | 50 | 73 |
| Kimobetsu | 263 | rusutsu base 422 | +159 | +0.9 / 2.6 | +1.9 / 2.4 | 47 | 36 | 18 | 35 |

Temperature is within 1.1 to 2.6 K MAE everywhere. Nozawa Onsen, 5 K warm at 09:00 on the first check, is
1.7 K warm now (a different weather regime; the valley-inversion explanation is still untested). Snow: on
the cold days 19 to 21 Dec model fresh depth and observed snow24h agree in size at Kutchan (9 and 18 cm
against 10, 10, 5), Hakuba (17 against 19 on 21 Dec) and Kimobetsu (12 and 13 against 12 and 10). Rain at
Hakuba and Nozawa Onsen on 12 to 18 Dec: no snow was observed and the model put almost all the water into rain.
Model precipitation is above the heated gauge at the Nagano stations (1.5 to 3.3 times), as expected from
undercatch plus the cell being higher than the valley, and 1.5 times at Sukayu.

## 6. Verdict on each rule adopted on 30 Nov

| rule | verdict | numbers |
|---|---|---|
| Freezing level with no crossing: extension below the cell from the lowest free-air level (not the 2 m temperature) | **held up** | mean MAE 177 m on 16 resorts (164 on the data it was tuned on) against 329 (2 m start) and 302 (cell height). Better than the 2 m rule at 14 of 16 resorts and than the cell rule at 15; worse at les-deux-alpes (258 against 215). In the 58 % cold-column stamps: 194 m against 457 and 412. Still +110 m too high there. Seven massifs, 32 stamps each, one weather type |
| The same replaced the first change (2 m start, which made MAE worse in the first check) | **held up** | the 2 m start is clearly the worst of the three here as well (bias -232 m) |
| Bands below the grid cell: 2 m temperature plus a fixed -6.5 K/km (Utah temperature) | **held up** | at all 4 stations it beats the raw cell 2 m (MAE 2.0 to 4.3 against 3.2 to 5.9 K), as on the first check (1.6 to 4.3 against 2.4 to 5.9). A cold bias of -1.4 to -4.3 K remains (-2.7 to -0.7 K in precipitation hours) and is worst near 0 C. Three of the four stations share one forecast cell |
| The same rule for new snow at the 10 below-cell French resorts | **inconclusive** | pooled ratio 1.04 at 1800 m (0.95 at the nearest band) with a range 0.05 to 2.85; totals of 2 to 15 cm. The two resorts that were far too dry on 21-23 Nov (les-deux-alpes, la-grave) now have bulletin ranges of 0 to 7 cm and the model gives 0 cm: inside the range on 7 of 7 days, which says nothing about a storm |
| Rain/snow split (rain vs snow near 0 C), a standing rule, tested here for the first time on storm days | **held up, with two misses** | France: a band is on the right side of the bulletin line (snow share 0.5 or more above it, less below) in 134 of 150 band-stamps, and 62 of 66 where the line sat between our bands. Japan near 0 C: 5 of 7 days right, 2 too much snow (section 7) |
| Density rule (new-snow density) | **inconclusive** | 8 station-days: MAE 39 kg/m3 against 42 for a constant 100; no new evidence (the observed values are depth-step artefacts) |

## 7. Does the modelled rain/snow split put the snow line in the right place?

**France.** 50 six-hourly stamps where the bulletin gives a rain-snow limit (PLUIENEIGE) and the model had at least
0.5 mm of precipitation in the six hours around it. Model snow line = the lowest height where the
precipitation-weighted snow share reaches 0.5, from 32 heights (500 to 3600 m). Found in all 50 (one at the
lowest height). **Model minus bulletin: bias +113 m, median +76 m, MAE 271 m; 66 % within 300 m.** By bulletin line height:
below 1300 m (37 stamps) bias +197, MAE 305 m; 1300 to 1800 m (13 stamps) bias -125, MAE 175 m. For the 22
stamps where the line lay between our lowest and highest band: **bias -27 m, MAE 129 m**. By resort the bias runs
-642 m (la-grave, one stamp) to +694 m (les-arcs, two stamps).

Resort-days where the bulletin limit lay between two bands (precipitation present):

| resort, day | bulletin limit m | bulletin cm | model cm base / mid / top | band heights m |
|---|---|---|---|---|
| flaine 12 Dec | 1200 | 3-5 | 0 / 6 / 13 | 682 / 1585 / 2485 |
| flaine 14 Dec | 1500 | 5-10 | 0 / 2 / 9 | same |
| avoriaz 12 Dec | 1200 | 3-5 | 5 / 14 / 16 | 1156 / 1705 / 2250 |
| avoriaz 14 Dec | 1500-1600 | 5-10 | 2 / 7 / 9 | same |
| chamonix 14 Dec | 1500 | 3-7 | 0 / 5 / 6 | 1232 / 2230 / 3232 |
| la-rosiere 12 Dec | 1100-1200 | 1-3 | 0 / 5 / 7 | 888 / 1845 / 2806 |
| meribel 12 Dec | 1200 | 1-5 | 1 / 4 / 5 | 1132 / 2025 / 2920 |
| courchevel 12 Dec | 1200 | 1-5 | 0 / 2 / 3 | 1110 / 1905 / 2702 |
| alpe-d-huez 14 Dec | 1600 | 0-2 | 0 / 1 / 1 | 1124 / 2220 / 3314 |
| serre-chevalier 18 Dec | 1300-1600 | 5-10 | 0 / 3 / 3 | 1219 / 1990 / 2764 |

Reading: when the limit sits at 1100 to 1600 m the base bands (680 to 1250 m) receive little or no snow and
the mid and top bands receive it, which is the right split. The error is in the amounts (the 12 Dec cases are
2 to 3 times the bulletin at mid band) more than in the line. Weak spot: the model line was 270 to 820 m too
high at val-disere, les-arcs and sainte-foy on the five stamps with a bulletin limit of 700 to 800 m (light precipitation, 0.6 to 2.3 mm).

**Japan near 0 C**, days with observed |T| of 3 C or less and 2 mm or more of precipitation (snow proxy = snow24h cm,
about 1 mm of water per cm). Seven cases:

| station, day | T obs / model | precip obs / model mm | snow24h obs cm | model snow share | verdict |
|---|---|---|---|---|---|
| Kutchan 13 Dec | -2.6 / -3.2 | 5.5 / 0.4 | 10 | 1.00 | right split, amount missed |
| Kutchan 18 Dec | +1.0 / +1.2 | 8.0 / 12.4 | 3 (depth -1) | 0.73 (6.7 cm) | too much snow |
| Sukayu 18 Dec | -1.7 / -2.4 | 18.0 / 32.0 | 7 (depth +2) | 0.83 (21 cm) | too much snow, and 1.8 times the water |
| Nozawa Onsen 21 Dec | -3.0 / -0.4 | 6.5 / 13.8 | 8 | 1.00 | right |
| Hakuba 17 Dec | +2.0 / +6.5 | 11.5 / 9.3 | 0 | 0.04 | right (rain) |
| Hakuba 21 Dec | -0.9 / -0.5 | 14.0 / 18.6 | 19 | 1.00 | right |
| Kimobetsu 18 Dec | +1.0 / -0.4 | 8.5 / 11.1 | 9 | 0.93 | right |

Utah had no day with precipitation near 0 C in this window (observed |T| within 3 K in precipitation hours: none).

## 8. The evaluation-05 experiment on this period

Hypothesis (`05_band_temperature_below_cell.md`): in precipitation hours (model precipitation of at least 0.1 mm)
use the free-air temperature from the pressure-level profile at the band height where the profile reaches
it (including the levels below the cell, which are the model's own extrapolation), else the current value.
Computed in the evaluation code only (`band_temp_study` helpers); precipitation, humidity, pressure and
new-snow density are unchanged. Model code untouched.

**Utah temperature at station height** (only 17 to 19 hours per station have model precipitation; K, bias / MAE
in those hours): Snowbird -2.71 / 2.71 now, -2.12 / 2.12 hypothesis; Atwater -0.71 / 0.86 and -0.42 / 0.69;
Brighton -1.09 / 1.12 and -0.80 / 0.86; Mill-D North -0.80 / 1.00 and -0.53 / 0.78. The hypothesis has the lower MAE
at 4 of 4 stations, by 0.17 to 0.60 K. All hours: unchanged to 0.04 K (the rule only touches those hours). Model snow
is unchanged (18.3 / 16.1 mm). No hour had an observed temperature within 3 K of 0 C.

**France, 10 below-cell resorts** (nearest band below the cell: flaine, val-disere, tignes, la-rosiere,
val-thorens, courchevel, la-plagne, la-grave, les-deux-alpes, serre-chevalier). Mean ratio, now to hypothesis:
**1.040 to 1.037 at 1800 m**; 0.948 to 0.936 at the nearest band. Resorts improved / worse / equal (0.02 tolerance):
1 / 2 / 7 at 1800 m. The largest worsening of |ratio - 1| is +0.05 (flaine at 1800 m, 1.30 to 1.35; at the nearest band +0.06, la-grave 0.07 to 0.01,
both close to zero); the largest gain is flaine at the nearest band (0.77 to 0.92). Band minus free air in precipitation hours is within
0.8 K at 14 of 16 resorts, +0.7 K flaine, -2.0 K tignes and **-4.3 K la-grave** (the current band is colder than the free air).

**Acceptance rule of note 05 (section 7)**, with the site count scaled from 6 of 8 to 3 of 4 (we have four SNOTEL
sites and no French point stations; three of the four share one forecast cell):

| scoring | temperature at least 3 of 4 | mean ratio nearer 1 | no resort worse by more than 0.15 | Utah not worse | outcome |
|---|---|---|---|---|---|
| ratios at 1800 m (the note's own advice) | pass (4 of 4) | pass, by 0.003 | pass (+0.05) | pass | adopt, taken literally |
| ratios at the nearest band | pass | FAIL (further from 1 by 0.012) | pass | pass | do not adopt |

**Outcome and recommendation: do not adopt, keep the fixed -6.5 K/km.** The literal rule says adopt at 1800 m
only because a mean ratio moved by 0.003; the rule has no minimum effect size, and the same comparison fails
at the nearest band. The one real gain, 0.2 to 0.6 K in 17 to 19 hours at three non-independent stations, is not
large enough to justify a rule that needs the below-cell pressure levels the model treats as unreliable. The
period had almost no snow where the two rules differ (all ten below-cell resorts had a bulletin sum of at most 15 cm). Re-run on
the next storm cycle with the French bulletin feed up to date; the code reruns with `--end`.

## 9. Sanity of the scores (not a validation)

Read from the exported files of the pipeline run of 21 Dec 06:51 UTC (10 days, 24 cells each: 3 bands, 8
aspects). Three snowiest resort-days per region (24 h new snow of the snowiest band):

| region | resort, day | new snow cm | best cell | worst cell | classes of the 24 cells |
|---|---|---|---|---|---|
| french-alps | la-grave 20 Dec | 54 | top W 93 cold_powder | base N 5 dust_on_crust | dust_on_crust 8, powder 8, cold_powder 8 |
| french-alps | les-deux-alpes 20 Dec | 40 | mid E 73 powder | base N 0 wet_snow | powder 10, wet_snow 8, wind_affected 6 |
| french-alps | avoriaz 20 Dec | 36 | top SE 71 powder | base N 0 rain_crust | powder 16, rain_crust 8 |
| hokkaido | asahidake 19 Dec | 45 | mid N 96 cold_powder | top NE 2 wind_slab | cold_powder 16, wind_affected 5, wind_slab 3 |
| hokkaido | asahidake 20 Dec | 37 | mid N 99 cold_powder | top NE 4 wind_affected | cold_powder 16, wind_affected 8 |
| hokkaido | furano 20 Dec | 33 | mid N 91 cold_powder | top NE 0 wind_slab | cold_powder 16, wind_affected 4, wind_slab 4 |
| niigata-nagano | hakuba 26 Dec (forecast) | 41 | top N 93 powder | base N 33 powder | powder 24 |
| niigata-nagano | myoko 27 Dec (forecast) | 39 | mid N 36 cold_powder | top E 33 cold_powder | cold_powder 16, powder 8 |
| niigata-nagano | lotte-arai 27 Dec (forecast) | 37 | top N 36 cold_powder | base N 30 powder | cold_powder 16, powder 8 |
| tohoku | hakkoda 18 Dec | 27 | mid N 18 powder | base N 0 wet_snow | wet_snow 8, powder 8, wind_affected 8 |
| tohoku | hakkoda 19 Dec | 25 | mid N 28 powder | top N 0 wind_affected | heavy_powder 8, powder 8, wind_affected 5, wind_slab 3 |
| tohoku | hakkoda 26 Dec (forecast) | 17 | mid N 27 powder | top SE 5 cold_powder | powder 12, dust_on_crust 8, cold_powder 4 |
| benchmark-us | snowbird 23 Dec (forecast) | 23 | mid W 62 cold_powder | top E 16 cold_powder | cold_powder 21, wind_affected 3 |
| benchmark-us | alta 22 Dec and 23 Dec (forecast) | 17, 16 | mid W 63 and 68 cold_powder | top NE 23, top E 18 | cold_powder 24 |

Nothing looks physically absurd in these. The warm base bands of the 20 Dec French storm (T up to +2 to +6 C, 3.5 to 9.7
mm rain) are scored 0 to 5 as dust_on_crust, wet_snow or rain_crust, and the cold tops 71 to 93; the wind classes
(wind_affected, wind_slab) appear at the tops with 28 to 47 km/h, not at 10 km/h. Automatic scan of all 8640 cells
of all ten days: crust class in a band with at least 10 cm new snow: 0; cold_powder where the day maximum is above 0 C: 0;
powder with at least 3 mm rain: 0; score 80 or more with under 10 cm of powder: 0; wet_snow with a day maximum
at or below 0 C: 0; wind_affected or wind_slab with the band's wind maximum under 15 km/h: 4 of 3744 cells (all
Snowbird 23 and 24 Dec, SE aspect, flag `wind_loaded` from the earlier 32 km/h day: a lee deposit, plausible). Two
things to look at by eye or with data: the asahidake mid N cell shows 90 cm of powder on 20 Dec against 37 cm of new snow
that day (it adds the previous days and, apparently, wind deposit), and north slopes are the best cell in most of the rows above, probably
through the sun and wind terms (not tested here). Looks are unverified.

## 10. What looked wrong, and what could not be checked

1. **Precipitation at Utah (largest miss).** On 13 and 14 Dec HRRR (the blend's source for past hours at both
   forecast cells) gives 0.0 mm while the gauges rose 5.1 to 12.7 mm and GFS and IFS give 1.6 to 4.4 mm. Model storm-day
   precipitation is 0.38 of the gauges (46.8 of 124.5 mm). It happened on 28 Nov too. Evidence in the cached files: `data/cache/forecast/blended/alta.npz`
   and `snowbird.npz`, `precip_by_model_mm` (`gfs_hrrr` against `gfs_global`, `ecmwf_ifs025`) and `fc.precip_mm` equal to `gfs_hrrr`. Not a
   bug in our rule code; it is the blend taking precipitation from the first valid model, here HRRR (`src/powder_atlas/fetch/blend.py`). A cross-model
   check (flag when the chosen model is dry and two others are not) is the obvious guard.
2. **Over-snow at the rain-to-snow border in Japan, 18 Dec.** Sukayu: model 32 mm and 21 cm of snow against 18 mm and 7 cm;
   Kutchan 6.7 cm against 3 cm. Both at 0 to +1 C. The same day is the Hakkoda 27 cm "snowiest" day in section 9.
3. **France 18 Dec under-snow** (3 cm against 20 cm summed bulletin midpoints) and **12 Dec over-snow in Chablais and
   Savoie** (6 to 14 cm against 3 to 5 cm): at the bulletin's scale, one day each, no pattern.
4. **Utah cold bias** (-1.4 to -4.3 K at station height, up to -6 K near 0 C at Snowbird): the cell is the input, but our rule leaves it.
5. **Freezing level** is still +110 m too high in cold columns and 258 m MAE at les-deux-alpes (the one resort where the 2 m start was better).
6. **Weather-model snow depth as a gate.** In the table D1 of `tables.md` the weather model's cell depth is far under the
   bulletin at val-thorens (29 cm against 80 to 110 cm), alpe-d-huez (15 against 40 to 75) and over it at sainte-foy (103 against 15 to 30 at
   1500 m, cell height different). The model gates on depth below 0.30 m (`snow/snapshot.py`, `gate_snow_depth_m` in `snow/params.py`); the 21 Dec
   export shows `thin_cover_unknown` on all 24 cells of serre-chevalier on 18 Dec, and on none of val-thorens. Not enough to call a bug;
   one more reason to compare with the bulletin depth.

**Could not be checked.** The storm of 19 to 21 Dec in France (no bulletin newer than the 18 Dec issue, and the 21 Dec
Utah partial day is dry); the 10 to 11 Dec storm (forecast cache starts 11 Dec 00Z, no API calls allowed); lead-time skill (four
archived runs); density against a sound reference; wind, crust and the score (no observations); settling; a point-observation
source in France (Meteo-France daily HNEIGEF and RR at stations, the better test of new snow than a massif range); station
precipitation undercatch; hourly (rather than 09:00) AMeDAS.

## 11. Next checks

1. Re-run with `--end` once the bulletin feed has the 19 to 22 Dec issues: the storm the model has today (54 cm at la-grave) is the real test of
   the below-cell and rain/snow rules and of the experiment of section 8 on more than 15 cm.
2. Add the cross-model precipitation flag of point 1 and re-score Utah with GFS or IFS beside HRRR.
3. Start the daily shadow archive so forecast-time numbers can be scored; log AMeDAS 09:00 JST maps each day (JMA drops them after ten days).
4. Point observations in France and more SNOTEL sites (at least eight, as note 05 asks) for the experiment; the 6-of-8 criterion cannot be met with four.
5. Look at the 18 Dec Japanese over-snow with hourly AMeDAS (temperature, precipitation and depth at 10 minutes) before touching any threshold.
