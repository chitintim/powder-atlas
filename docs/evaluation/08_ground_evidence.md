# 08. Ground evidence for the early-season gate

Date: 2026-12-21. Code: `src/powder_atlas/snow/ground.py` and the gate in `snow/snapshot.py`. Spec: `docs/design/02_powder_quality_model.md`
5.5 D8 (amended 2026-12-21). Every threshold below is a HEURISTIC; nothing here is verified against ground observations.

## 1. The misfire

The model replays the last 10 days only, so it never knows what the new snow lies on. Since 30 Nov the gate capped `underneath` at 0.40 when
the weather model's own snow depth at the grid cell (`snow_depth_m`, ECMWF IFS, a coarse cell averaging valleys and peaks) was below 0.30 m.
The second observation check (`06_second_observation_check.md`, section 10 point 6) found that cell depth far under the French bulletin
snow-depth tables: Val Thorens 29 cm against 80 to 110 cm, Alpe d'Huez 15 cm against 40 to 75 cm. High resorts with a real base were capped.

## 2. Measured: model cell against the bulletin table

French bulletins in the cache (all issued 18 Dec 2026, so 3 days old on 21 Dec). Bulletin figures are the table interpolated to each band
height, north / south column, in cm; `-` = more than 300 m outside the table (which spans 1500 to 2500 m, Chablais 1000 to 2000 m), no
bulletin evidence. Cell = model cell depth in cm on 18 Dec / 21 Dec.

| resort | massif | cell 18 / 21 Dec | base / mid / top m | base N/S | mid N/S | top N/S |
|---|---|---|---|---|---|---|
| val-disere, tignes | Haute-Tarentaise | 103 / 115 | 1559 / 2510 / 3456 | 38/23 | 120/90 | -/- |
| val-thorens | Vanoise | 29 / 42 | 1726 / 2455 / 3181 | 53/31 | 107/78 | -/- |
| meribel | Vanoise | 47 / 66 | 1132 / 2025 / 2920 | 0/0 | 82/61 | -/- |
| courchevel | Vanoise | 47 / 66 | 1110 / 1905 / 2702 | 0/0 | 70/50 | 110/80 |
| les-arcs | Haute-Tarentaise | 72 / 93 | 1199 / 2205 / 3214 | 0/0 | 108/84 | -/- |
| la-plagne | Vanoise | 72 / 93 | 1217 / 2140 / 3058 | 0/0 | 88/66 | -/- |
| chamonix | Mont-Blanc | 82 / 105 | 1232 / 2230 / 3232 | 65/40 | 143/128 | -/- |
| la-grave | Oisans | 78 / 109 | 1457 / 2500 / 3543 | 0/0 | 115/50 | -/- |
| alpe-d-huez | Grandes-Rousses | 15 / 30 | 1124 / 2220 / 3314 | 0/0 | 99/60 | -/- |
| les-deux-alpes | Oisans | 78 / 109 | 1284 / 2400 / 3511 | 0/0 | 103/44 | -/- |
| serre-chevalier | Pelvoux | 21 / 51 | 1219 / 1990 / 2764 | 0/0 | 54/20 | 100/65 |
| sainte-foy-tarentaise | Haute-Tarentaise | 103 / 115 | 1507 / 2065 / 2620 | 31/16 | 103/81 | 120/90 |
| la-rosiere | Haute-Tarentaise | 82 / 107 | 888 / 1845 / 2806 | 0/0 | 78/60 | -/- |
| flaine | Chablais | 51 / 75 | 682 / 1585 / 2485 | 0/0 | 47/27 | -/- |
| avoriaz | Chablais | 48 / 66 | 1156 / 1705 / 2250 | 0/0 | 56/36 | 80/60 |

Reading it. (1) The cell is one number for three bands. The bulletin differs by band: 0 cm at the bases below the snow limit and 20 to 143 cm at
mid height, so one coarse number cannot answer "is there snow here". (2) Where the cell was low (Val Thorens 29, Alpe d'Huez 15, Serre
Chevalier 21) the mid-band bulletin figure was 1 to 7 times higher (cell over bulletin north 0.15 to 0.39). (3) The lowest cell in any French
case, over all 10 days, is 15 cm. No French case reads under 5 cm, so the data say nothing about what a cell under 5 cm means. (4) The
bulletin table stops at 2500 m: 12 of 16 top bands (above 2800 m, or above 2300 m in Chablais) have no bulletin evidence.

## 3. The rule

Per resort, band and slope group (north-ish or south-ish), the best evidence, in this order:

1. **Bulletin.** The newest snow-depth table of the resort's massif in `data/cache/avalanche/`, at most 7 days old on the build date.
   Linear in altitude between rows; 0 below the table's snow limit for the slope group; the end value held up to 300 m beyond the first or last
   row, none farther. North column for N, NE, E, NW; south column for SE, S, SW, W. HEURISTIC: the bulletin does not say how its two columns
   split the compass, and east is arbitrary.
2. **Model cell.** The cell depth at the snapshot hour, flagged coarse.
3. **Floor.** The snow our own model keeps beneath the powder run of the cell (ender cohort and older). Narrower than "all snow we
   modelled": otherwise a first storm vouches for its own base and the gate would never fire on new snow over grass, the case it exists for.

The gate fires when `max(evidence, floor)` is below 0.30 m for a bulletin figure and below **0.05 m** for the model cell alone. With no evidence
the gate does not fire and `thin_cover_unknown` works as before.

**Why 0.05 m.** The data cannot support a threshold. In 24 French band-days the old rule fired, the bulletin mid-band depth was 60 to 107 cm
in all but one case (20 cm on the south slopes of Serre Chevalier); no French case is below 15 cm to show what a lower reading means. 0.05 m is the fallback asked for: the lowest value that
still catches a cell reading bare ground. It is not calibrated.

## 4. What changed

- `snow/ground.py` (new), `snow/snapshot.py`, `snow/params.py` (`gate_model_cell_m`, `ground_max_age_days`, `ground_extrap_m`),
  `score/explain.py` (`gate_sentence`), `export/build.py`, `export/schema.py`, `export/model_card.py` (three parameter entries).
- The why-sentence names its evidence, for example "The avalanche bulletin of 18 Dec gives about 14 cm at 1,750 m on south slopes, so new
  snow may sit on grass or rocks." or "The weather model has about 15 cm on the ground in this grid cell, so ...".
- Each day's band summary: optional `ground_depth_cm` (the thinner of the two slope groups, the floor not included), `ground_depth_source`
  (`bulletin`, `model cell`, `none`), `ground_depth_date`. The resort file `attribution` gains the Météo-France credit when a bulletin figure is used.
- The pipeline reads the cached bulletin XML offline (no request). Without the cache it falls back to the model cell. Run the avalanche stage
  BEFORE the pipeline for the best evidence.
- Only the snow-depth table is read. Nothing from the bulletin's danger assessment reaches the score or the text.

## 5. Result on the cached run (21 Dec, offline)

Cells with the gate firing on 21 Dec, bands (cells): before, then after.

| region | before | after |
|---|---|---|
| Hokkaido | 6 (48) | 0 |
| Tohoku | 12 (96) | 6 (48) |
| Niigata / Nagano | 18 (144) | 0 |
| French Alps | 0 | 16 (108) |
| Utah | 0 | 0 |
| total | 36 (288) | 22 (156) |

Over all 10 days (cells, of 8 x 3 x 10 per resort): Hokkaido 384 to 0, Tohoku 960 to 394, Niigata/Nagano 1416 to 372, French Alps 192 to 1080, Utah 0 to 0.

Two opposite effects. In France the gate now fires where the bulletin says there is no snow (base bands under the snow limit, such as
Meribel at 1132 m) and no longer where the cell merely reads low (Val Thorens and Alpe d'Huez at mid height). In Japan the only evidence is the
model cell and its threshold fell from 0.30 to 0.05 m, so the cap came off where the cell read 5 to 30 cm.

Best score today, changes over 5 points: niseko-united 33 to 82, kamui-ski-links 23 to 59, hakkoda 26 to 65, myoko 31 to 73, nozawa-onsen 26 to
49, shiga-kogen 22 to 39, madarao 25 to 59, lotte-arai 33 to 83, kagura 30 to 73. No French or Utah resort moves today (Alpe d'Huez moves on past and
forecast days: 19 Dec 10 to 26, 20 Dec 27 to 66, 26 Dec 6 to 15). The Japanese jumps come from the threshold, not from new evidence there.
Whether a 27 cm cell at Niseko means a real base is UNVERIFIED (section 7).

## 6. What it does not do

- It is not a base-depth product. The reported `ground_depth_cm` is evidence for a gate, not a depth to ski on, and the score never uses it as an amount.
- Bulletin depths are massif-wide estimates at three altitudes, with the north/south split above; a resort's slopes can differ. A table 3 to 7 days old
  does not know the storm since (the 19 to 21 Dec storm is after the 18 Dec issue).
- Above the table (2800 m; most French top bands) there is no bulletin evidence and the coarse cell is used.
- Japan and Utah have no bulletin depth here and still rely on the coarse model cell (JAN is link only, its content is not copied).

## 7. How to validate

- Utah: SNOTEL snow depth (element SNWD, NRCS report generator) at the stations of `06_second_observation_check.md`; compare to the cell depth
  and to the gate on days of 0 to 15 cm.
- Japan: JMA AMeDAS hourly snow depth (積雪深) at Sukayu, Kutchan, Nozawa Onsen and the other stations of the Japan table there. Test the 0.05 m
  threshold on the days the cell reads 5 to 30 cm.
- France: a station depth series (Météo-France or a ski area measurement), not available as open data here yet.
