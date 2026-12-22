# 09 — Regional weather context (explanation only)

Status: implemented 2026-11-30 in `src/powder_atlas/context/`. Amends the plan in `02` section 9 (see "Differences from 02").
Evidence tags are those of `docs/research/08_regional_meteorology.md`: VERIFIED, VERIFIED-snippet, recalled, [E] (expert guess).

## 1. What is shown and why

Each day of a resort file gains `context`: up to 3 plain sentences saying what weather pattern the model has over the
resort. They explain; they never touch a score, class, flag, headline or confidence (a test builds a resort with and
without the context and compares everything else). Each line is `{text, basis, source}`. `basis` is `rule` when the line
quotes a VERIFIED rule of thumb with its source, otherwise `description`. Where a pattern name or threshold is only our
guess, the sentence says "resembles" or "the kind of" and `source` says so. A day that does not meet a rule's snow gate
(below) gets the wind sentence, plus the temperature-trend sentence if that applies. Every line carries its `source`
whatever its `basis`; lines that describe the model's own fields say so ("description of the model's wind and
temperature fields"). The web side shows the source.

Never written: that a wind direction is "good for" a named resort (those tables are [E]), anything about avalanches,
superlatives, or the words banned in `02` section 8. The schema also rejects "nan", "None" and "null" in the text.

## 2. Flow summary (`context/stats.py`)

Window 24 h: the 24 hourly values ending at the 09:00 local snapshot. Window lifts: the 7 hours after it (to 16:00). The
rules use the 24 h window, or the lift window when only that one has 1 mm of precipitation (the wind sentence then starts
"During lift hours,"). Per level (925, 850, 700, 500 hPa): vector-mean wind direction (speed-weighted u/v, so 350 and 10
degrees give 0), mean speed, direction constancy |vector mean| / mean speed, mean and minimum temperature, mean RH, mean
geopotential height. A statistic needs 75 % of the window's hours. A level whose pressure is within 1 hPa of the surface
pressure or above it is below the model ground and is ignored; the steering level is then 700 instead of 850 hPa and the
sentence names the level. A direction is quoted only when constancy is 0.5 or more (our choice, [E]); otherwise the
sentence says the wind was variable. Also: precipitation total and hours of 0.1 mm or more, mean RH 850-700 hPa, and the
temperature trend at the steering level (first third against last third of the precipitation hours, at least 6 such
hours, change of 2 K or more). The `trend` sentence also needs 1 mm of precipitation in the window and at least one end below 3 °C.

## 3. Rules

All temperature tests use the whole-degree value that is printed, so a sentence never contradicts its own number.
Precipitation means 1 mm or more in the window.
**Snow gate** (amended 2026-11-30 after the late review): the Japanese temperature-guide and sea-effect sentences, and
the French named-regime sentences, are gated on the snow the model gives the resort, not on millimetres of
precipitation. The numbers are the mid-band `new_snow_24h_cm` and `rain_mm` of the same day's `bands_summary` (the
exporter passes them in; nothing is recomputed): 3 cm or more for `sea_effect`, `jma_t850` (-6 tier), `inland_wind`,
`fr_nw`, `fr_atlantic`, `fr_retour`; 10 cm or more for `jma_t850` (-9 tier) and `jma_triple`; the -6 tier also needs mid-band
rain under 1 mm. Unknown snow means the gated sentences are left out. Tense: "were" / "was" for past days, and for today once 09:00 has passed;
"will be" otherwise. Compass words use 8 points; speeds are rounded to 5 km/h, heights to 100 m.

| Key | Where | Fires when | Wording (abridged) | Basis, source, tag |
|---|---|---|---|---|
| `wind` | all | a wind speed exists at 850 (else 700) hPa | "Winds at about 1,500 m were from the north-west at about 45 km/h." | description |
| `jma_t850` | Japan | precipitation, snow gate, 850 hPa mean at or below -6 °C (3 cm, mid rain under 1 mm) or -9 °C (10 cm) | "At about 1,500 m the air was about -8 °C. That is -6 °C or colder. By the rule of thumb Japanese forecasters use, that means snow, not rain, down to low levels." (-9: "That is -9 °C or colder, the level Japanese forecasters associate with heavy snow in the mountains.") The -12 °C "plains" tier of the briefing is deliberately unused: all Japanese resorts are mountain sites | rule; JMA Fukuoka briefing, Watanabe 2024-12-03; VERIFIED, agency slides |
| `jma_triple` | Japan | `sea_effect` test passes and 500, 700, 850 hPa at or below -30, -20, -10 °C | "Japanese forecasters have a rough guide to heavy snow in a winter-monsoon pattern. It asks for -30, -20 and -10 °C or colder at about 5,400, 3,000 and 1,400 m. All three were met (about ...)." | rule; same source; VERIFIED |
| `sea_effect` | Japan | precipitation, snow gate 3 cm, 850 hPa direction from 247.5 to 11.25 degrees (west-south-west to north), 850 hPa at or below -6 °C | "At about 1,400 m the air was coming from the west at about -9 °C. Cold air crossing the Sea of Japan is the usual pattern for sea-effect snow." | description; Steenburgh & Nakai 2020 (flow, VERIFIED) and JMA -6 °C |
| `inland_wind` | niigata-nagano only | `sea_effect` test passes | "Studies of Japan's Hokuriku coast compared low-level winds of about 30 km/h or less, 40 to 50 km/h and 60 km/h or more. Stronger winds tended to carry more sea-effect snow inland, onto the mountains. The low-level wind here was about ..." | description; Veals et al. 2019 via Steenburgh & Nakai 2020; bins VERIFIED (8.8, 11.5-13.6, 16.4 m/s at 290 degrees) |
| `fr_nw` | French Alps | as above, snow gate 3 cm, 700 hPa direction in the NW point (292.5 to 337.5), 700 hPa speed 8 m/s or more, mean RH 850-700 at least 70 % | "...It is the kind of north-westerly flow French forecasters call a 'régime de nord-ouest'." Research 08: thresholds NOT verified, hence the hedge | description; vocabulary recalled, thresholds [E] |
| `fr_atlantic` | French Alps | as `fr_nw` but direction 202.5 to 292.5, and the window freezing level known | "...coming from the west. This resembles an Atlantic westerly to south-westerly flow. The freezing level was about 2,300 m on average over the same 24 hours." | description; recalled, [E] |
| `fr_retour` | resorts whose massif in `registry/avalanche_regions.json` is Haute-Tarentaise or Haute-Maurienne | as `fr_nw` but direction 67.5 to 157.5 (E and SE points) | "...This resembles the easterly pattern called a 'retour d'est'. That usually needs a low over the western Mediterranean too, which this single-point forecast cannot show." | description; skipass.com explainer, VERIFIED-snippet; thresholds [E] |
| `fr_rain_snow` | French Alps | precipitation; a band lies within 100 m of (freezing level - 400 m) to (freezing level - 200 m) | "Météo-France's rule of thumb puts the rain-snow limit 200 to 400 m below the freezing level. The freezing level was about 2,900 m on average over the 24 hours. By that rule, the limit was roughly 2,500 to 2,700 m. That is close to the upper mountain (about 2,500 m), where rain or wet snow is possible." | rule; Météo-France, La limite pluie-neige; VERIFIED (partial read). The 100 m margin is ours |
| `us_nw` | Utah | precipitation, 700 hPa NW point, speed 8 m/s or more | "...from the north-west, crossing the Great Salt Lake towards the Wasatch. any lake-effect snow depends on the lake's temperature, which we do not use." | description; Alcott et al. 2012, VERIFIED |
| `trend` | all | precipitation and a trend as in section 2 | "At about 1,500 m the air was turning colder through the rain or snow. From about -4 °C early to about -9 °C late." | description |

The freezing level in `fr_atlantic` and `fr_rain_snow` is the mean over the same 24 h window as the rest of the context
(`context.build.window_freezing_level`, at least 22 valid hours of the model's freezing level, derived where the model has none), NOT
the calendar-day `bands_summary.freezing_level_m`; the text says "on average over the 24 hours". The two can differ by hundreds of metres
with a front. `fr_foehn` was dropped: no verified criterion (research 08 E8).
Order: the wind sentence, then the rules in the order of the table's group (Japan: `sea_effect`, `jma_t850`,
`jma_triple`, `inland_wind`, `trend`; France: `fr_retour`, `fr_nw`, `fr_atlantic`, `fr_rain_snow`, `trend`;
Utah: `us_nw`, `trend`), cut at 3 lines in all. Because of the cut, `jma_triple` and `inland_wind` show only when fewer
rules fire.

## 4. Left out on purpose

- Favourable-sector tables and any "good for resort X" wording: all [E] (research 08 E10). Not used.
- Yamayuki/satoyuki label: research 08 has the wind bins (VERIFIED) but no computable cut-off ([E] ramp 8 to 16 m/s). Only the
  qualitative bins sentence is used, and only for niigata-nagano, because the studies are of the Hokuriku coast and
  transfer to Hokkaido or Tohoku is untested.
- South-coast low: needs a low-pressure position south of Honshu, which a point forecast cannot show.
- JPCZ: needs a multi-point upstream grid. Juhyo and wind closures: no sourced thresholds.
- JMA's "500 hPa at or below -36 °C" figure: research 08 could not find it. Not used.
- Lake-effect (Utah): the Alcott et al. test needs the lake temperature, which we do not fetch.
- Foehn snow loss, mildness of Atlantic air, which massifs win in a regime: [E] or recalled. Not claimed.
- The retour d'est's real trigger (a low near the Balearics and Corsica) is not visible here, hence "resembles". The massif
  list includes every Haute-Tarentaise resort in the registry (Les Arcs and Sainte-Foy as well as Val d'Isère).

## 5. Known weaknesses

- The JMA levels come from a Kyushu-oriented press briefing; resort heights are colder than the plains the guide is
  for (research 08 A5, caveat 1). Model 850 hPa values are from a 9 to 25 km grid.
- Tense: when a lift-hours window is chosen for today, the sentence is future tense until the lifts have closed. Tense is fixed at build time, so a day-old file still says "will be"; past days read as observation although they are archived forecasts (the page says so elsewhere).
- The Japanese rules read 850 hPa only (no 700 hPa fallback where 850 is below the model ground); Snowbird has no steering line on some days. Left as they are.
- Speed floors (8 m/s), the RH gate (70 %), the 0.5 constancy and the 2 K trend are our own and unvalidated.
- Past days are archived forecasts, not observations.
- Regime sectors are 8-point compass cuts; a flow at 292 degrees is "west", at 293 "north-west", with no blending.

## 6. Differences from 02 section 9

Section 9 planned 0 to 1 ramps and "setup favours X" lines driven by per-resort sector tables. Review 2026-11-30
(false confidence) and the [E] tags made that unsafe, so v0 ships threshold sentences only, each with a source or a plain
description, and no `regional_sectors.json`.

## 7. Future work: learning favourable sectors from history

1. Per resort, take 5 or more winters of archived hourly precipitation at the grid cell with 850 hPa (Japan) or 700 hPa
   (France, Utah) wind direction, speed and temperature from the same archive (ERA5 or the stored forecasts).
2. Keep hours below the snow limit (`T850` or the wet-bulb rule of `02` section 3). Bin by 30-degree direction and by speed
   class; for each bin take the mean precipitation per hour.
3. Ratio of the bin mean to the all-bin mean, bootstrapped by season (resample whole seasons). Call a sector productive
   only when the lower 90 % bound is above 1.2 and at least 5 seasons contribute.
4. Check against station snowfall (AMeDAS in Japan, S2M or BRA stations in France, SNOTEL in Utah), not only the model's
   precipitation, which is the quantity most in doubt at 9 to 25 km.
5. Only then add a sentence such as "Winds from this direction brought more precipitation here in past winters (n days)",
   with the count and the interval shown. The same archive can test the speed floors and the 1 to 3 events per winter
   frequency of a retour d'est.
