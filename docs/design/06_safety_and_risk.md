# Safety and risk

Status: draft, 2026-11-30; section 6 gained rules for the run figures on 2026-12-23, and section 5 rules for the 3D map the same day. Implements decision D10 and the repository's
"Safety" rules. Avalanche content is information with disclaimers and a link to
the official bulletin, never go or no-go advice. Where we have no bulletin
source, we say so.

## 1. Standing disclaimer

Exact wording. Shown on a resort page under the 3D map and in the avalanche section (with a short pointer line under the map), on `#/trip`, and on `#/about`.
The avalanche section is never one of the closed sections of a resort page. Text that the Share button hands out includes "Powder quality for skiing. Not a safety rating. Not lift status. Read the official avalanche bulletin." because the page's notices do not travel with it (2026-12-23).

> powder-atlas shows official avalanche bulletins as published, unchanged,
> from the sources named. It does not issue avalanche forecasts or ratings.
> Snow-quality scores, terrain maps and new-snow and wind numbers come from
> models, can be wrong, and do not show where it is safe. Avalanche
> conditions can change within hours and differ within one region. Always
> read the full official bulletin and judge the terrain yourself. Carry
> rescue equipment, and do not travel in avalanche terrain without training.
> A high powder score is never a reason to go.

It extends the draft in research 05 §C.1. SLF's limits-of-the-bulletin pages were
not read (research 05 §F Q6); read them before the text is final.

## 2. Presenting an official bulletin

Every excerpt shows: provider and product, "Météo-France, Bulletin d'estimation
du risque d'avalanche (BRA)"; massif name; issue time (`DATEBULLETIN`) and
valid-until time (`DATEECHEANCE` or `DATEVALIDITE`, research 05 §A.4), in local
time with zone; a link to the live bulletin, `https://meteofrance.com/meteo-montagne`
(research 05 §D row 1); the line "Source: Météo-France, BRA, Licence Ouverte
v2.0, updated {issue time}", with no suggestion of endorsement (research 05 §D
row 1); when we fetched it, with the staleness warning of §3; the standing
disclaimer.

Rules:

- Never change, average, merge, upgrade, downgrade or summarise a danger level.
  Show published values as received: `RISQUE1` below `ALTITUDE`, `RISQUE2`
  above, `RISQUEMAXI`, tendency fields and `PENTE` aspect flags (research 05
  §A.4). A map with one number per region says "highest in region" (research 05
  §C.1 rule 2).
- Show the original French text; no translation or paraphrase in v0. Do not
  show `SitAvalTyp` codes; their meaning needs Météo-France's guide (research
  05 §A.2).
- Rating chips carry the numeral and the published word as well as colour. Use
  the EAWS standard colours, read from its downloads page when implementing
  (unverified, research 05 §C.1). Draw our own chips; do not copy EAWS
  pictograms or logo, whose licence is not stated (research 05 §0 item 7).
- No go or no-go language, and no "safe" or "stable", including for low values.
  Our own numbers never use official colours, the numerals 1 to 5, or the
  danger words (research 05 §C.2).

## 3. States of the French panel

The site is static and may be opened many hours after `generated_at`. So the
browser decides the state at view time, from `valid_until` and its own clock.
The `status` written by the pipeline is a hint only. An expired rating is never
shown as current, and the page never prints a rating outside the closed fold
when `valid_until` is in the past.

| State | Test (browser, at view time) | What shows |
|---|---|---|
| Current | `valid_until` is in the future | Full excerpt with colour chips and all items of §2 |
| Expired | the latest bulletin found has passed `valid_until` | Heading "No current official bulletin is loaded here." Main button "Open today's official bulletin (Météo-France)", linking to `https://meteofrance.com/meteo-montagne`. Under it a closed `<details>` titled "For reference only: last bulletin we could load (issued {issue time, zone}, expired {valid-until, zone})". First line inside: "Expired. This is not today's bulletin. Do not use it to plan." Then the published items as plain numerals, no chips, no colour, plus the source and licence lines. |
| None | nothing in the last 7 days, or the fetch failed | The same heading and button. No fold, no colours. |

Why the fold. The data.gouv files run about 2 days behind (research 05 §0,
§A.4) and a bulletin lasts about a day, so the Expired state will be normal.
Research 05 §C.1 rule 3 says never show yesterday's rating as today's. Decision
D10 asks for a staleness warning. The panel keeps both: the link to today's
bulletin is the main action, and the old text sits in a dated fold with no
danger colours. The owners can still ask Météo-France about the lag (research
05 §F Q2). The `avalanche.report` aggregate stays excluded (licence unknown,
research 05 §F Q1).

Large domains (Espace Killy, Les Trois Vallées) may span massifs. Each resort
uses the massif containing its registry point (point-in-polygon) and the panel
adds: "This ski area may reach into neighbouring massifs. Check their
bulletins too."

## 4. Per-region table

| Region (registry) | Resorts | Official source | How we use it |
|---|---|---|---|
| French Alps (`french-alps`) | 16 | Météo-France BRA, 35 massifs, via data.gouv files, Licence Ouverte 2.0 (research 05 §A.4) | Excerpt (§2, §3) plus new-snow and wind context (§6) |
| Hokkaido (`hokkaido`) | 7 | JAN, a private non-profit, for some areas (research 05 §A.7). No other source known to us | Deep link where a JAN area applies, else the "no source" notice |
| Tohoku (`tohoku`) | 4 | No source found (research 05 §A.7) | "No source" notice |
| Niigata–Nagano (`niigata-nagano`) | 7 | JAN for Hakuba, Myoko, Kagura–Tanigawa–Hotaka; no source found elsewhere | Deep link or "no source" notice |
| Utah (`benchmark-us`) | 2 | Utah Avalanche Center (not researched; avalanche.org has no reuse licence found, research 05 §A.6) | Model benchmarks. Link only: "Utah Avalanche Center: https://utahavalanchecenter.org" (a link needs no licence; check the URL). No panel |

### Japan: JAN area for each resort

JAN has six areas: Hakuba; Myoko; Kagura–Tanigawa–Hotaka; Daisetsu–Tokachi;
Niseko–Yotei–Yoichi; Tateyama. It is HTML only, all rights reserved, no feed
(research 05 §A.7), so we link and never copy. No official polygons exist; the
match below is ours and approximate.

| Resort | JAN area | Basis |
|---|---|---|
| niseko-united | Niseko–Yotei–Yoichi | stated in research 05 §A.7 |
| rusutsu, kiroro | Niseko–Yotei–Yoichi | "at best" (research 05 §A.7) |
| furano, kamui-ski-links | Daisetsu–Tokachi | "partly" (research 05 §A.7) |
| asahidake | Daisetsu–Tokachi | our guess, not in research |
| tomamu | none confirmed | not in research |
| lotte-arai | none confirmed | may lie in Myoko City, inside the Myoko area (recalled, not checked); a person checks before launch |
| hakkoda, appi-kogen, zao-onsen, geto-kogen | none | no source found (research 05 §A.7) |
| hakuba; myoko; kagura | Hakuba; Myoko; Kagura–Tanigawa–Hotaka | stated |
| nozawa-onsen, shiga-kogen, madarao | none | named as uncovered by JAN (research 05 §A.7) |

Switzerland (SLF) and other services are not in v0. A person checks the uncertain rows against the JAN pages before launch
(research 05 §F Q4). Wording:

- Inside a JAN area: "The Japan Avalanche Network (JAN), a private non-profit,
  publishes avalanche bulletins for the {area} area in winter. It is not a
  government service. We do not copy its content. Open the JAN page: {link}.
  Check whether a bulletin is current." We do not say whether one is current,
  because we do not fetch it. An approximate match adds "This resort may be at
  the edge of, or outside, the area."
- No source: "We have no avalanche bulletin source for this area. That is not
  a sign of safety. Check local sources before you go." We make no claim about
  what other bodies publish. (Research 05 §A.7 tags the Japan negative
  `[unverified]`; it is not repeated here.) Add a line about Japan Meteorological
  Agency advisories only after a person has read the JMA pages.

## 5. Terrain-layer caveats

- Resolution. Mapterhorn mixes GSI 1, 5 and 10 m in Japan and IGN 1 and 5 m
  plus LiDAR HD 0.5 m in France; Hokkaido may be 10 m (research 06 §A2,
  inference). The terrain build records the resolution per resort (proposed
  `dem_resolution_m`) and the page prints it.
- Standing caveat: "Slopes are computed from a {N} m elevation model. Steepness
  can be underestimated by several degrees on narrow ridges, couloirs and cliff
  bands, and small features are not shown. Terrain outside the steep areas
  shown can still avalanche." (research 05 §B.2). Surface models include trees,
  so slope under forest is biased (research 06 §A3).
- The slope-angle overlay (a toggle in the 3D view) shows 30 degrees and
  steeper in four classes, 30–35, 35–40, 40–45 and over 45, in violet shades:
  our own convention, unverified as a standard (research 05 §B.1). Title
  "Terrain steepness. Not a hazard rating." Not in official colours. It always
  prints the DEM resolution caveat above. Ground slope is not
  snow-surface slope (research 07 §3.14).
- Per-run slopes are plain numbers; nothing flips at 30 degrees. Nothing is
  called ATES (research 05 §0 item 8). Run difficulty and grooming come from
  OpenStreetMap and are not safety information (research 06 §C6 item 7).

### 3D map rules the site follows (2026-12-23)

Code: `web/src/views/terrainSection.ts`, `web/src/lib/{cartography,mapReadout,mapTour}.ts`; tests:
`web/src/views/mapNotices.test.ts`, `web/src/lib/mapTourResorts.test.ts`.

- A line under the map, outside any closed section, says: "A model of snow quality: 3 height bands, 8 facings, from
  one weather-grid square, not slope by slope. It says nothing about avalanche conditions, closures or whether terrain
  is controlled." The standing disclaimer stays under the map.
- A tapped patch is described as a patch: "This describes the whole patch, not this exact spot. Off-piste terrain is
  not assessed." Where less snow lies on the ground than the powder modelled, the card and legend say so.
- The second view is "modelled powder", never "snow depth". Its legend says it includes snow moved by wind and is not
  an avalanche assessment.
- The slope-angle key and "Terrain steepness. Not a hazard rating." sit directly under the map while the layer is on.
- Full screen pins "Powder quality only. Not a safety rating and not avalanche information." with the official
  bulletin link, or says none is listed. The full standing disclaimer is not repeated inside full screen.
- "Show me round" is not a route and not a ranking: views go round in geographic order and are chosen from terrain
  only, never from scores. It never starts by itself and is off while the slope-angle layer is on.
- No wind-affected, loaded or lee terrain is marked on the map. No lift or run is called open or closed.

## 6. Our own indices

Allowed names: "New snow and wind (model output, not an avalanche
forecast)", "New snow (model)", "Wind (model)", "Freezing level (model)".
Never, as a description of our output: avalanche forecast, danger, hazard,
risk, rating, level, stable, safe, unsafe, or low to very high as a level.
Quoting an official bulletin, or a negation such as "not an avalanche
forecast", is fine.

Rules (research 05 §C.2): plain units; blue palette; no 1 to 5, official
colours or avalanche icons; no threshold that flips a symbol to a warning; the card sits directly under the official bulletin card or the "no
bulletin source" notice; it states model, run time and units and: "Might be
wrong by tens of cm in complex terrain. How much new snow matters depends on
weak layers and wind, which no model here knows. Read the official bulletin."
We quote no amount at which snow becomes a problem, and no figure from any
source, next to our own numbers. Where we have no bulletin source the card
adds "We have no avalanche bulletin source for this area. That is not a sign
of safety."

v0 contents: new snow 24 h and 72 h per band, maximum wind and direction and
freezing level, from `bands_summary`. The per-aspect wind bar and 48 h sum of
research 05 §C.2 are not in the contract and stay out until reviewed; the
flags `wind_loaded` and `wind_scoured` are not copied here. In our own
sentences the wind flags read "wind-drifted snow has collected here" and
"wind-packed snow"; the words "slab", "loaded" and "stable" are not used for
our output.

### Next snow and the other forward-looking lines (rules the site follows, 2026-12-23)

Code: `web/src/lib/nextSnow.ts`; definition: [12_summary_file.md](12_summary_file.md). Nothing here is an avalanche
statement.

- A share of forecast runs is said as "N in 10 forecast runs", rounded down, "all" only when it is every run. Never a
  percentage or a chance.
- An amount from the runs comes with its share, its time window and our main forecast. List rows and map popups carry
  no run-based amounts.
- Missing data reads "Not available", never "no snow" or 0.
- Run figures are hidden when the runs are over 18 hours old or the forecast over 24 hours old (rules of thumb).
- The fuller words say these are runs of one coarse model, not a true chance, and tend to give too little in big
  mountain snowfalls (unverified here).
- A "Powder day to watch" with a score under 40 says that our score is low.
- "Could be sunny with fresh snow" is marked a rule of thumb, covers today and two more days, and has the official
  avalanche bulletin link in the same element, or says none is listed. It is shown when it applies and never as "not
  sunny". Clear days after heavy snow can be days of high avalanche danger.
- The day at a glance describes snow, rain, temperature, cloud and wind. It gives no score for part of a day.
- The wind word is modelled wind, not gusts, and speaks only of lifts (rule of thumb).

## 7. Product risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| Over-trusting the score | The best cell is often steep, cold, north-facing terrain, where people go. Fresh snow and wind are also what official bulletins warn about. | "Not a safety rating" beside every score. Each page that ranks resorts carries "Read the avalanche bulletin first." once, linking to the avalanche section of About, with a line that each resort page links to the official bulletin where one exists or says we have no source (it never flips on a threshold). The same notice sits in the header block of the resort page, under the score and verdict, and links to the avalanche section there, which is never closed. Disclaimer. No go language. Confidence shown. |
| Coarse precipitation | One grid cell feeds all bands (contract `notes`). Global models are 25 to 55 km and smear mountain precipitation (research 01 §9 item 3). Peak hourly snowfall at Kiroro ran from 0.10 to 2.45 cm per hour across models (research 01 §2.5). Short-range models end at 2 to 3 days (research 01 §9 item 10). | Regional models first. Confidence from lead time and agreement. A visible note. Failures reported in `05_evaluation_plan.md`. |
| Stale data | A failed or late scheduled refresh can leave old numbers up. | Age always shown; an old-data notice sits above the score on a resort page, and a closed section of old forecast runs says so in its summary line; notices at 24 and 72 hours (`04_ui_information_architecture.md` §8); stale marking (`03_data_architecture.md` §10). |
| In-bounds or out-of-bounds | The model does not know lift status, closures, patrol or controlled areas. A high score can sit on a closed or uncontrolled slope. Japan's ungroomed runs are tagged `backcountry` (research 06 §C3), and powder ranking favours them. | Ranking caption. Tag "Ungroomed. May be outside the controlled area." Link to the resort. Decision: the default run list shows `piste:type=downhill` only; ungroomed or off-piste tagged runs sit behind a switch, are listed apart, and carry the tag on every row. |
| Past days, bad terrain data, misread words | Past days are archived forecasts (research 01 §9 item 8). Run attributes and slopes are approximate. "Wind-packed" could be read as a warning about stability. | Label "model estimate"; §5 caveats; the glossary says it describes skiing, not stability. |
| Licence breach, scraping | Sources have conditions. JAN allows reference use only (research 05 §A.7). | `03_data_architecture.md` §11 checklist; attribution on every page; links only for JAN. Not legal advice. |
| Outage, privacy, liability | OpenFreeMap has no SLA and Mapterhorn is young (research 06 §A2, §B). Tile hosts see IP and viewport. A user may act on our output. | Fallback sources; disclosed tile requests, no analytics or cookies; MIT licence has no warranty; about page; disclaimer; no advice. |

## 8. What we will not build

- Route recommendations or "best line" suggestions in avalanche terrain; any
  "safe route" tool; terrain classes labelled ATES (research 05 §B.3).
- Our own avalanche danger, risk or stability ratings, or go/no-go outputs.
- Summaries or translations of bulletin text beyond the unchanged excerpt.
- Scrapers of JAN or of sources whose terms forbid it; tokens, cookies or keys
  that bypass an access model (research 05 §A.4); EAWS pictograms before a
  licence is confirmed; user avalanche reports; anything implying approval by
  Météo-France, JAN, SLF or EAWS.
