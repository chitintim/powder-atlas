# Safety and risk

Status: draft, 2026-11-30. Implements decision D10 and the repository's
"Safety" rules. Avalanche content is information with disclaimers and a link to
the official bulletin, never go or no-go advice. Where no bulletin exists, we
say so.

## 1. Standing disclaimer

Exact wording, shown in every avalanche panel, under the 3D view and on `#/about`.

> powder-atlas shows official avalanche bulletins as published, unchanged,
> from the sources named. It does not issue avalanche forecasts or ratings.
> Snow-quality scores, terrain maps and snow-loading numbers come from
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

| State | Test | What shows |
|---|---|---|
| Current | now is before valid-until | Full excerpt with colour chips and all items of §2 |
| Expired | the latest bulletin found has passed valid-until | "Last published bulletin (expired)", same items, ratings as plain numerals with no colour fill, and: "This is not today's bulletin. Open the live bulletin." |
| None | nothing in the last 7 days, or the fetch failed | "No current official bulletin could be loaded." and the live link. No colours. |

Conflict to know about. The data.gouv files run about 2 days behind (research
05 §0, §A.4) and a bulletin lasts about a day, so the panel will usually be
Expired. Research 05 §C.1 rule 3 says never show yesterday's rating as
today's, and §D.1 says to show "no current official bulletin" instead; decision
D10 says show it with a staleness warning. The table keeps both: show it, grey
it, make the live link the main action. The owners decide whether to accept
this, ask Météo-France about the lag (research 05 §F Q2), or use the
`avalanche.report` aggregate, which D10 excludes (licence unknown, research 05
§F Q1).

Large domains (Espace Killy, Les Trois Vallées) may span massifs. Each resort
uses the massif containing its registry point (point-in-polygon) and the panel
adds: "This ski area may reach into neighbouring massifs. Check their
bulletins too."

## 4. Per-region table

| Region (registry) | Resorts | Official source | How we use it |
|---|---|---|---|
| French Alps (`french-alps`) | 16 | Météo-France BRA, 35 massifs, via data.gouv files, Licence Ouverte 2.0 (research 05 §A.4) | Excerpt (§2, §3) plus snow-loading context (§6) |
| Hokkaido (`hokkaido`) | 7 | No official bulletin. JAN, a private non-profit, for some areas (research 05 §A.7) | Deep link where a JAN area applies, else "none" notice |
| Tohoku (`tohoku`) | 4 | None found (research 05 §A.7) | "None" notice |
| Niigata–Nagano (`niigata-nagano`) | 7 | JAN for Hakuba, Myoko, Kagura–Tanigawa–Hotaka; none found elsewhere | Deep link or "none" notice |
| Utah (`benchmark-us`) | 2 | Not researched; avalanche.org has no reuse licence found (research 05 §A.6) | Model benchmarks. No avalanche panel |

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
| tomamu, lotte-arai | none confirmed | not in research |
| hakkoda, appi-kogen, zao-onsen, geto-kogen | none | none found (research 05 §A.7) |
| hakuba; myoko; kagura | Hakuba; Myoko; Kagura–Tanigawa–Hotaka | stated |
| nozawa-onsen, shiga-kogen, madarao | none | named as uncovered (research 05 §A.7) |

Switzerland (SLF) and other services are not in v0. A person checks the uncertain rows against the JAN pages before launch
(research 05 §F Q4). Wording:

- Inside a JAN area: "The Japan Avalanche Network (JAN), a private non-profit,
  publishes avalanche bulletins for the {area} area in winter. It is not a
  government service. We do not copy its content. Open the JAN page: {link}.
  Check whether a bulletin is current." We do not say whether one is current,
  because we do not fetch it. An approximate match adds "This resort may be at
  the edge of, or outside, the area."
- None: "No official bulletin for this area — that is not a sign of safety.
  Japan has no government avalanche warning. Local patrol, guides and local
  advice may know more." (research 05 §A.7, §D.1).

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
- Later slope classes 27–30, 30–35, 35–40, 40–45, over 45 degrees: our own
  convention, unverified as a standard (research 05 §B.1). Title "Terrain
  steepness. Not a hazard rating." Not in official colours. Ground slope is not
  snow-surface slope (research 07 §3.14).
- Per-run slopes are plain numbers; nothing flips at 30 degrees. Nothing is
  called ATES (research 05 §0 item 8). Run difficulty and grooming come from
  OpenStreetMap and are not safety information (research 06 §C6 item 7).

## 6. Our own indices

Allowed names: "Snow-loading context (model output, not an avalanche
forecast)", "New snow (model)", "Wind (model)", "Freezing level (model)".
Never, as a description of our output: avalanche forecast, danger, hazard,
risk, rating, level, stable, safe, unsafe, or low to very high as a level.
Quoting an official bulletin, or a negation such as "not an avalanche
forecast", is fine.

Rules (research 05 §C.2): plain units; blue palette; no 1 to 5, official
colours or avalanche icons; no threshold that flips a symbol to a warning; the card sits directly under the official bulletin card or the "no
official bulletin" notice; it states model, run time and units and: "Might be
wrong by tens of cm in complex terrain. Critical amounts depend on weak layers,
which no model here knows." For critical amounts we quote sources that
disagree (Norway's bulletin site 30 to 50 cm; a Tyrol glossary 10 to 20 cm in
unfavourable conditions, research 05 §C.2) and set no threshold. In Japan it
adds "Absence of a bulletin is not an indication of safety."

v0 contents: new snow 24 h and 72 h per band, maximum wind and direction and
freezing level, from `bands_summary`. The per-aspect wind-loading bar and 48 h
sum of research 05 §C.2 are not in the contract and stay out until reviewed;
the flags `wind_loaded` and `wind_scoured` are not copied here.

## 7. Product risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| Over-trusting the score | The best cell is often steep, cold, north-facing terrain, where people go. Fresh snow and wind also raise avalanche danger (critical new-snow figures, research 05 §C.2). | "Not a safety rating" beside every score. Avalanche notice at the top of the resort page. Disclaimer. No go language. Confidence shown. |
| Coarse precipitation | One grid cell feeds all bands (contract `notes`). Global models are 25 to 55 km and smear mountain precipitation (research 01 §9 item 3). Peak hourly snowfall at Kiroro ran from 0.10 to 2.45 cm per hour across models (research 01 §2.5). Short-range models end at 2 to 3 days (research 01 §9 item 10). | Regional models first. Confidence from lead time and agreement. A visible note. Failures reported in `05_evaluation_plan.md`. |
| Stale data | A manual refresh can leave old numbers up. | Age always shown; notices at 24 and 72 hours (`04_ui_information_architecture.md` §8); stale marking (`03_data_architecture.md` §10). |
| In-bounds or out-of-bounds | The model does not know lift status, closures, patrol or controlled areas. A high score can sit on a closed or uncontrolled slope. Japan's ungroomed runs are tagged `backcountry` (research 06 §C3), and powder ranking favours them. | Ranking caption. Tag "Ungroomed. May be outside the controlled area." Link to the resort. Open point: whether to rank them. |
| Past days, bad terrain data, misread words | Past days are archived forecasts (research 01 §9 item 8). Run attributes and slopes are approximate. "Wind-packed" could be read as a slab warning. | Label "model estimate"; §5 caveats; the glossary says it describes skiing, not stability. |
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
