# UI information architecture

Status: updated 2026-11-30 to match the built pages; page orders and the trip route updated 2026-12-23, again that day for the next-snow features, and for the 3D map. Field names come from `00_contract_v0.md`; avalanche
wording from `06_safety_and_risk.md`; score and classes from
`02_powder_quality_model.md`. Vanilla TypeScript, MapLibre GL JS 6, hash routing
(decision D2).

## 1. Pages and routes

| Route | Page | Shareable state (hash query) |
|---|---|---|
| `#/` | Map, ranked list, day strip, region filter | `date=YYYY-MM-DD`, `region=french-alps\|hokkaido\|tohoku\|niigata-nagano`, `sort=3\|5`, `weekend=1`, `map=score\|today\|3\|5` |
| `#/resort/{id}` | One resort | `day`, `band=base\|mid\|top`, `aspect=N\|NE\|...` |
| `#/about` | Method in plain words, limits, sources and licences, disclaimer, privacy; sections for the ensemble block, the weather context and the trip planner | none |
| `#/trip` | Trip planner, loaded lazily; `07_trip_planner.md` | `from`, `leave`, `back`, `drive`, `door`, `days`, `conn` (rules also kept in `localStorage`) |

The full route list, including Week ahead, Compare, Best days and More, is in [ARCHITECTURE.md](../ARCHITECTURE.md).

An unknown id shows the "not found" state (§9) with a link to `#/`.

Home: a day strip opened on today, then one control line: a region select (four regions plus All; My resorts
when something is starred; the Utah benchmarks are "used to check the model"), Sort (Best snow, or most new snow over
the next 3 or 5 mornings, counted from 09:00 today) and List / Week ahead / Map; "This weekend" sits beside the day
strip and ranks by the better of Saturday and Sunday still ahead. A multi-day sort turns the day choice off, and the
other sorts are off without `summary.json` or with a forecast over 24 hours old. At most three rows carry a "next
snow" line (dates and share of runs, no amounts). The map puts a number on each resort (score, or new snow), one
bubble per region when zoomed out; it is points on a flat base map, not a snow map of the area, and a tapped marker
opens a small card. The top
three resorts are the answer card and are not repeated; rows 4 to 12 follow, then "Show all 36". A row gives name,
region, the score as a tile with its word, new snow and one short line. A legend line, "Powder score, 0 to 100. Darker
is better.", appears where scores first appear. The notice "Read the avalanche bulletin first." appears once on each
page that ranks resorts, with a line that each resort page links to the official bulletin where one exists or says we
have no source. It is the same for every score. Week ahead has one compact row per resort with small day tiles; on a
phone the first 12, then "Show all".

Resort, top to bottom: notices about old data or a date that is not there (above the score); header (name, local name,
region, Save, Share, Compare); score tile and word; new snow, modelled powder and ground depth; verdict and "Forecast:
confident / fairly confident / uncertain"; the avalanche notice linking to the full section; the week strip (with the
word "wind" on days of about 40 km/h or more on top); the "Next snow in the forecast runs" card with its "Powder day to
watch" line; section links; the day at a glance ("New by 09:00", morning, midday, afternoon) and then hour by hour; where on the mountain (rose, folded away when the scores differ by less than 3 points; table
and "Snow by height" closed; one height at a time on a phone); what might spoil the skiing; the 3D resort map; the full
avalanche section, **always open**; then closed sections: fresh snow across the forecast runs (its summary line says
the figure is a share of runs, not a true chance, and says so when the runs are old), why this score, resort facts and
links, and data and limits. A "Was this right?" link to a GitHub issue sits at the foot.

Trips: after the first choice the city, dates and filters fold to one summary line. A searchable city picker (76 cities
and 8 "already there" starts), a first guess from the browser's time zone. The first 8 results, then "Show more"; each
result has a closed Flights block and a Details button. Caveats are said once per page.

## 2. Score scale and labels

| Score | Label | Fill (proposed) | Text | Contrast |
|---|---|---|---|---|
| 0 to 19 | Poor | `#E6EAEF` | `#10202E` | 13.7 to 1 |
| 20 to 39 | Fair | `#BCD2E8` | `#10202E` | 10.7 to 1 |
| 40 to 59 | Good | `#7FAEDB` | `#10202E` | 7.1 to 1 |
| 60 to 79 | Very good | `#2F6DB5` | `#FFFFFF` | 5.3 to 1 |
| 80 to 100 | Exceptional | `#1A3A7A` | `#FFFFFF` | 10.9 to 1 |

- The powder map and the score-coloured runs on it use their own blue ramp over the same five steps, reversed in
  dark theme so the best step is the brightest (`web/src/lib/mapRamp.ts`).
- One hue, light to dark, deliberately not green to red, so it cannot read as
  avalanche danger (research 05 §C.2). Contrasts were computed from these
  proposed values; re-check by script in CI. Neighbouring steps differ by only
  1.3 to 2.3 to 1, so a score always appears as number plus label ("78 Very
  good"), never colour alone.
- New snow is always the model's figure for mid mountain for the 24 hours to 09:00 resort time that day, marked
  "forecast" until that 09:00 has passed (`web/src/lib/snowLabel.ts`).
- Caption wherever a score leads: "Powder quality for skiing. Not a safety
  rating. Not lift status." Scores are integers; one or two points mean nothing.
  A cell of class `unknown` shows "No fresh snow data" and no score or band
  (the JSON keeps `score: 0`); it is never called "Poor". A dry-spell cell
  (class `firm`, no new snow in the window) says "No fresh snow in the last N
  days. We do not know the state of the old snow." The colour scale starts at
  "Poor" only for cells that have fresh snow.

## 3. Components and the contract fields behind them

| Component | Shows | Fields |
|---|---|---|
| Map marker, list row | score tile and word; name, region, new snow 24 h to 09:00 (mid), one line with the class, run share and confidence; data age for the page | `index.resorts[].outlook[day]`: `best_score`, `best_cell`, `class`, `new_snow_24h_cm`, `headline`; `name`, `region`, lat, lon |
| Day strip | date, kind, confidence mark | `outlook[].date`, `kind`, `confidence`; on the resort page also `days[].kind`, `confidence` and a tick "snow in lift hours" from `refill_lift_hours_cm` |
| Rose | 24 cells: 3 rings (bands) × 8 sectors (directions) | `days[].cells[]`: `band`, `aspect`, `score`, `class`, `flags` |
| Why panel | selected cell: score, class, flags, why sentences, six component bars, loose-snow depth, surface density | `score`, `class`, `flags`, `why[]`, `components`, `powder_depth_cm`, `powder_depth_low_cm`, `powder_depth_high_cm`, `surface_density_kg_m3` |
| Band table | per band: new snow 24 h and 72 h, density, snow during lift hours, temperature, wet-bulb max, wind and direction, rain, freezing level, sunshine | `days[].bands_summary[]` |
| Weather context | up to 3 sentences for the selected day; a line that quotes a rule of thumb shows its source | `days[].context[]`: `text`, `basis` (`rule` or `description`), `source` |
| Ensemble block | per band: typical new snow with a plausible range, chance of 5, 15 and 30 cm or more, chance of rain, powder-day chance in words; a note that these are shares of 51 members of a coarse model, not calibrated; a cue when the detailed model lies outside the ensemble range | `probability/{id}.json` `days[].per_band[].display`, `model`, `notes`, `attribution`; `probability/index.json` for the list tag |
| Hourly timeline | per band temperature, wet-bulb, snowfall, rain, wind, density; freezing level, cloud | `hourly.time`, `hourly.freezing_level_m`, `hourly.cloud_cover_pct`, `hourly.bands.*` |
| Terrain and runs | runs coloured by cell score; ranked list; lifts | `terrain/{id}.json` run properties (`band`, `aspect`, `difficulty`, `grooming`, `length_m`, `slope_*_deg`) joined to `cells`; `terrain/index.json` for counts, bounding box, camera, coverage note |
| Avalanche panel | defined in `06_safety_and_risk.md` | `avalanche` |
| Provenance | models and hours, licences, run time, notes | `sources[]`, `attribution[]`, `generated_at`, `notes[]` |

- Label `refill_lift_hours_cm` "New snow during lift hours (cm)" unless
  `02_powder_quality_model.md` defines it otherwise. `index.json` carries `kind`
  and `confidence` in every outlook entry, so the home page needs no resort
  file. The pipeline computes `kind` in the resort's time zone at generation
  (Japan and France can disagree about "today" near midnight UTC).
- Depths show as a range with "about" ("About 30 cm, 25 to 40 cm"), from
  `powder_depth_low_cm` and `powder_depth_high_cm`; densities as "about 65
  kg/m³". Values are already rounded in the JSON.
- A run with `aspect: null` (flatter than 6°, per the contract) has no cell
  score and shows without colour. `wind_affected` is both a class and a flag;
  show the flag only when the class is something else.
- Past days (`kind: past`) are archived forecasts, not measurements (research
  01 §9 item 8): label them "model estimate". Their confidence is never
  "high".

### Why panel and confidence

Shows the `why` sentences in order (most limiting first), then six labelled
bars (Loose snow depth, Snow lightness, Wind, Surface, Layering, What is
underneath), "Score = 100 × product of the six" and the lowest factor named.
Confidence is Low, Medium or High in words, a three-step icon and one line of
cause (decision D8); the icon tooltip says "Rough guide, not measured."
Footer: "Modelled from forecasts. It does not know grooming, traffic, closures
or real snow depth. Snowfall comes from one forecast grid cell (2.5 to 25 km)
and is the same at every height; the real top is probably snowier, the real
base less snowy, and the amounts are uncertain by tens of percent." The same
sentence sits under the band table.

## 4. Wording rules

- Plain words, short sentences. Say "slope direction" in headings (compass
  letters on first use) and "band" with metres ("Top, 1,180 m"). Every number
  has a unit; density "65 kg/m³" is glossed once as "very light; water is
  1,000".
- No avalanche vocabulary for our own output ("slab", "loaded", "danger",
  "risk", "safe", "stable") and no "go", "no-go",
  "recommended route" or "best line" (research 05 §C.2). Run ranking means snow
  quality only. Hedge where true; heuristic numbers are not shown as facts.

| Class key | Label | One line for a skier |
|---|---|---|
| `cold_powder` | Cold powder | Light, dry, very cold snow. Deep and easy to ski. |
| `powder` | Powder | Loose, dry snow of normal weight. |
| `heavy_powder` | Heavy powder | Loose but heavy and wet-feeling. More work on gentle slopes. |
| `settled_powder` | Settled powder | Older snow that has packed down but is still soft. |
| `wind_affected` | Wind-affected | Moved by wind: patchy, firm and deep areas side by side. |
| `wind_slab` | Wind-packed | Stiff, uneven surface left by wind. Describes how it skis, not stability. |
| `dust_on_crust` | Dusting on crust | A thin layer of new snow over a hard crust. You feel the crust. |
| `sun_crust` | Sun crust | Hard surface from sun melting the top, then refreezing. |
| `melt_freeze_crust` | Frozen crust | Hard surface from melting and refreezing. May soften if it warms. |
| `rain_crust` | Rain crust | Hard crust where rain fell and froze. |
| `wet_snow` | Wet snow | Wet or melting, heavy and sticky. |
| `firm` | Firm | Packed or hard, little loose snow on top. With no new snow in the window: old snow, state unknown. |
| `unknown` | Not enough information | The model cannot say. No score is shown. |

| Flag key | Label | Meaning |
|---|---|---|
| `wind_affected` | Wind moved this snow | Wind has reshaped the surface here. |
| `wind_loaded` | Wind moved snow here | Wind-drifted snow has collected here: the slope faces away from the wind. Describes depth and surface, not stability. |
| `wind_scoured` | Wind stripped this slope | Slope faces the wind, so there is less snow. |
| `sun_affected` | Sun has worked on this | Sun may have crusted or warmed this direction. |
| `rain_on_snow` | Rain fell on snow | Rain fell during the period. |
| `refrozen` | Refrozen | Melted snow has frozen again. |
| `upside_down` | Heavy on top of light | Denser snow over lighter snow skis worse than depth suggests. |
| `right_side_up` | Light on top of heavy | The lightest snow is on top, which skis best. |
| `thin_cover_unknown` | Cover may be thin | Under 40 cm of skiable snow, and we do not know what is underneath. In early season the model may show little or no snow on the ground. |
| `rain_snow_line_near` | Rain–snow line close | Rain may fall at this height or just below. |

## 5. Accessibility

Target WCAG 2.2 AA (general knowledge, not the research; check the current
text): text contrast 4.5 to 1 or more, graphics and focus outlines 3 to 1.

- No meaning by colour alone: colour pairs with label and number, and the rose
  also fills higher for higher scores, so grey-scale reads.
- Rose keyboard model (a grid, one tab stop, roving focus): Tab enters on the
  selected cell (default the best cell). Left and Right move around the 8
  directions and wrap; Up and Down move between bands without wrapping; Home
  and End jump to the first and last direction; Enter or Space selects and
  fills the why panel; Escape returns focus to the heading. A polite live
  region announces "Top, north. 78, very good. Cold powder."
- "Show as table" swaps the rose for a real table (rows bands, columns
  directions, cells "78 Very good"). Band and hourly views are real tables or
  have one.
- `prefers-reduced-motion`: camera jumps, no auto-play.
- The list fully replaces the map; every map action is also a button. Reflow
  at 320 px, zoom to 200 percent, `lang="ja"` on Japanese names.

## 6. Mobile layout

- Single column. The day strip scrolls sideways with visible edges and keyboard
  access; the date is also in the heading. Home: list first; a List / Map switch at
  narrow widths, where the map takes the list's place.
- Resort: sections stack in the order of §1; the band table shows one height at a time on a phone; the hourly timeline scrolls in its own labelled box with a table
  fallback; touch targets 44 px or more; nothing hover-only.
- 3D needs WebGL2 (research 06 §D1) and phone speed is unmeasured: limit pitch,
  cap pixel ratio, open the 3D section collapsed.

## 7. Terrain view (3D)

v0 (decision D11; research 06 §A, §B):

- MapLibre terrain from Mapterhorn (fallback AWS tiles), basemap OpenFreeMap
  (fallback VersaTiles). Runs are lines on the terrain, coloured by the score
  of their cell on the chosen day, with a white casing; lifts are dark lines on white: cabins thick, chairs thin,
  drags dashed. Run and lift names show from zoom 11.5.
- Powder map: the terrain itself is coloured by the day's score, or modelled powder, for each patch's elevation
  band and facing, using the zone raster (contract 00, "Zone raster"). Layer order, bottom to top: elevation tint
  (off while patches show), patches, shading, slope angle, lifts, runs. On a wide screen the map loads by itself when
  it scrolls into view; on a narrow screen, or with data saver on, it waits for "Show 3D map".
- Section layout: the map; then, directly under it, the tour caption, the slope-angle key when on, the line saying
  what the colours are and any map notice; then the tapped-patch card, the controls and the legend. Under the map
  block: the standing disclaimer, a pointer to the avalanche section, and closed sections for the runs, sun and
  shade, and about the map. Nothing covers the terrain.
- Controls in view: previous, Play and next day; "Show me round"; time of day; Score or Modelled powder; model wind;
  "More". Under "More": powder map, runs, lifts and slope angle, run colour (score or difficulty), powder opacity,
  viewpoints, full screen and "Hide 3D map". No Play under reduced motion; the tour is stepped by hand.
- Ranked run list under the map, in a closed section, sorted by cell score: name (or "Unnamed
  run"), score and label, difficulty, length, mean and maximum slope. Selecting
  a row moves the camera. By default the list shows
  `piste:type=downhill` runs only. Ungroomed or off-piste tagged runs sit
  behind a switch, are listed apart, and every row says "Ungroomed. May be
  outside the controlled area." Filter: difficulty.
- Caption, directly above the list inside that section: "Ranked by modelled snow quality only. It does not
  say whether a run is open, groomed, patrolled or safe. Map data can be wrong."
  Difficulty and grooming come from OpenStreetMap and are not safety
  information (research 06 §C6 item 7).
- Hillshade lit from the sun's position with a time slider (about 07:00 to
  18:00 local, on the chosen date); with the sun down it is shaded evenly and the page says so. Caption: "Shading shows sun direction, not
  shadows cast by other mountains." (research 06 §D3).
- Slope-angle overlay, a toggle that is off by default: 30 degrees and steeper
  in four classes (30–35, 35–40, 40–45, over 45), violet shades, not
  avalanche colours, titled "Terrain steepness. Not a hazard rating.", with the
  DEM resolution caveat (research 05 §B.1, §B.2; `06_safety_and_risk.md` §5).
  The image loads only when the toggle is switched on.
Later: cast shadows from precomputed masks (research 06 §D3), contours, ortho
drape, self-hosted tiles. Off-piste zones need their own safety review first.

## 8. Empty, stale and error states

| State | Trigger | What the page shows |
|---|---|---|
| Loading, data age | files in flight; every page | skeleton rows and "Loading forecasts" in a live region; always "Updated 2026-11-30 16:00 UTC (5 hours ago)" |
| May be out of date | older than 24 h (assumption) | top notice "This forecast may be out of date." |
| Out of date | older than 72 h (assumption) | scores greyed, banner "Out of date. Do not rely on it." |
| Resort stale or missing | `status` in the resort file (`ok` or `stale`, `00_contract_v0.md`); no file means missing | stale: "Last good data from {time}" in text and icon; missing: listed, "No forecast yet for this resort." |
| Load failure, unknown id | fetch error; bad route | "Could not load forecasts" with retry and a link to about; "We do not know this resort." with a link home |
| Low confidence, class `unknown`, past day | fields | words and icon; nothing is hidden |
| Avalanche none, expired, current | `avalanche` file; state decided in the browser at view time | panels in `06_safety_and_risk.md` §3; an expired rating is never printed outside its closed fold |
| WebGL2 missing, tile host fails | map fails; 3 different terrain tiles fail within 20 seconds (12 if only "not found") | list and tables only, "The map needs WebGL2"; or switch to the fallback style or terrain with a visible note |
| Storage blocked, offline | try and catch, fetch error | everything works, choices not remembered; v0 does not cache data offline |
| No ensemble file, no context lines | file missing or day absent | the block is absent, never zero |
| No data in a production build | `index.json` missing | "nothing has been published" message; sample data is never shown. The development server alone falls back to sample data and says so |
| Logistics file missing | `transfers.json` not loaded | the trip page says it has not been published yet |

## 9. Deliberately not shown, and open points

Not shown: base depth and model snow depth (models differ up to 8 times,
research 01 §9 item 4); lift, run or grooming status; crowds or track-out; any
avalanche rating, problem icon or EAWS pictogram of ours (licence unconfirmed,
research 05 §A); route suggestions in avalanche terrain; a single "go skiing"
verdict; ads, trackers, sign-in, comments, user
reports; flight prices or timetables (the trip planner shows road times, assumed flight windows,
rough flight times, listed nonstop routes and outside search links, `07_trip_planner.md`). The ensemble
shares are shown, always labelled as not calibrated, and never merged into the
score. Open for the
owners: Utah benchmarks in public, French and Japanese text (research 07 §7
item 11), the 24 and 72 hour stale thresholds.
