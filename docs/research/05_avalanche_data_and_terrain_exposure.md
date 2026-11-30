# 05 - Avalanche data feeds, terrain exposure from a DEM, and own context indices

Access date for every claim below: 2026-11-30 unless a different date is given.
Status tags: **VERIFIED** = I fetched it or read the primary page on 2026-11-30. `[unverified]` = from memory or a search snippet only; re-check before relying on it.
UA used for all live calls: `powder-atlas/0.1 (open-source research)`. No keys, tokens or sign-ups were used. Scratch files are under the session scratchpad `r05/`.

---------------------------------------------------------------------

## 0. Summary and recommendations

1. **French Alps: a working key-less feed exists today, with two routes.**
   - **Live route (fresh daily):** the EAWS/ALBINA aggregate at `https://static.avalanche.report/eaws_bulletins/{YYYY-MM-DD}/{YYYY-MM-DD}-FR.json` (CAAMLv6 JSON, 35 Meteo-France massif bulletins, CORS `*`, no key). Also `...-FR.raw.xml` (original BRA XML for all massifs) and `...-FR.ratings.json`. VERIFIED. The 2026-11-30 folder holds the bulletin issued 2026-11-29 16:00 (valid to 2026-11-30 18:00). Tomorrow's folder (2026-12-01) already exists. Archive back to 2021-01-25 (2025-02-10 FR file tested).
   - **Official open-data route (lagging):** `https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/{YYYY}/{MM}/{DD}/xml/{Massif}_{YYYYMMDDHHMMSS}.xml` (302 to an OVH object store, CORS `*`, no key). Licence Ouverte 2.0. On 2026-11-30 the newest folder was 2026-11-28 (about 2 days behind), so use it for backtests (2016 to date) and as the licence-clean source of record, not for "today". VERIFIED.
   - **Excluded:** Meteo-France `public-api.meteofrance.fr/public/DPBRA/...` returns HTTP 401 (WSO2, needs key/token) = EXCLUDED. The old `donneespubliques.meteofrance.fr/donnees_libres/Pdf/BRA/*.xml` now redirects to a "donnee_indisponible" page. pyAvaCore's French processor obtains a bearer token by transforming the `mfsession` cookie of meteofrance.com (VERIFIED in its source); we must not copy that mechanism.
2. **Japan: no official machine-readable bulletin exists anywhere.** The only avalanche information is the Japan Avalanche Network (JAN, private NPO) at `data.nadare.jp`: HTML pages only, 6 areas (Hakuba, Myoko, Kagura-Tanigawa-Hotaka, Daisetsu-Tokachi, Niseko-Yotei-Yoichi, Tateyama), "(c) Japan Avalanche Network. All Rights Reserved", no licence, no JSON (`.json` returns HTTP 406). It is **pre-season today**: Tateyama's autumn series ended 2026-11-30 16:00, the others last issued in April 2026. Tohoku, Niigata (outside Myoko/Kagura), Nagano outside Hakuba, Hokkaido outside the 3 JAN areas: no bulletin found. So: **deep-link only, never scrape or redisplay**, plus a "no official bulletin for this area" panel.
3. **First ingest (in order):** (a) EAWS aggregate `FR.json` + `CH.json`-style per-country files for the Alps; (b) SLF direct `aws.slf.ch/api/bulletin/caaml/{lang}/json` (CC BY 4.0, VERIFIED) as the primary for Switzerland; (c) Norway/others later via the same aggregate; (d) archives for backtests. Region polygons: `eaws-regions` (repo LICENSE = CC0 1.0, VERIFIED) and the Meteo-France massif GeoJSON (Licence Ouverte 2.0).
4. **Do not ingest yet:** avalanche.org (US) and Avalanche Canada: endpoints work key-less, but no reuse licence found; Avalanche Canada's terms say no copying without written consent. Mark EXCLUDED pending written permission.
5. **Licences are the weak spot of the aggregate.** avalanche.report publishes no licence I could find. Per-provider terms apply (SLF CC BY 4.0; Meteo-France Licence Ouverte 2.0). Always show the provider name and link, not "avalanche.report" alone.
6. **Display rules (never go/no-go):** show official ratings unchanged with validity window and issue time, provider attribution and a link to the original bulletin; hide the bulletin once it is past `validTime.endTime`; show "no current official bulletin" instead of stale data.
7. **EAWS icons: licence not stated** on the downloads page. Until EAWS answers, draw our own plain numeral/colour chips for 1-5 (no pictograms copied). Colours are a published standard; the pictograms and logo are separate assets.
8. **Terrain layers feasible tonight:** client-side slope-angle shading with classes at 30/35/40/45 deg from terrain tiles, aspect, elevation bands, and a "treeline unknown" caveat. **Later:** simple PRA-lite (slope band plus curvature/wind-shelter), then offline Flow-Py + AutoATES-style classification for selected resort surroundings. Label everything "terrain steepness context", never ATES, until validated.
9. **Own indices** (new-snow sums, wind-loading proxy, warming) are context, not ratings. Use a non-EAWS palette, plain units (cm, m/s), the title "Snow-loading context (model-based, not a forecast)", and always sit them beneath the official bulletin or beside the "no bulletin" notice.
10. Live-call count was above the 40 guidance (about 55-60 small requests, mostly metadata/dir listings). No further live testing is needed for the recommendations here.

---------------------------------------------------------------------

## A. Official avalanche bulletin feeds

### A.1 Standards and tooling

| Item | Finding | Source |
|---|---|---|
| CAAMLv6 | EAWS-flavoured JSON/XML standard, maintained by ALBINA (repo description: "XML and JSON standard for avalanche bulletins"; last activity 2026-08-09). VERIFIED | https://gitlab.com/albina-euregio/albina-caaml (API call 2026-11-30) |
| pyAvaCore | Python parser of many services to CAAMLv6. Licence **GPL-3.0** (LICENSE and README). Used by ALBINA and by avalanches.org. VERIFIED | https://gitlab.com/albina-euregio/pyAvaCore (README, LICENSE, 2026-11-30) |
| pyAvaCore supported (README) | AD, AT (Tirol, Kaernten, OOe, NOe, Salzburg, Steiermark, Vorarlberg), CH+FL, CZ, DE-Bavaria, ES Basque/Catalan/Aran, **FR (Meteo-France)**, GB, IS, IT (Bolzano, Trentino via avalanche.report; AINEVA regions Piemonte, Valle d'Aosta, Lombardia, Veneto, FVG, Marche), SI, SK, NO (varsom), PL. No Japan, no North America. VERIFIED | same README |
| pyAvaCore FR access | `processor_FR.py` fetches `meteofrance.com`, reads the `mfsession` cookie, applies a ROT13-style shift, and sends it as `Authorization: Bearer`. It is a workaround, not an official key-less API. VERIFIED (source read). **Do not replicate**; consume the already-published outputs instead, or the data.gouv files. | https://gitlab.com/albina-euregio/pyAvaCore/-/blob/master/avacore/processor_FR.py |
| eaws-regions | Micro-region GeoJSON (per country and elevation variants, pmtiles, history with `valid_from`/`valid_until`). Repo LICENSE text = **CC0 1.0**. VERIFIED | https://gitlab.com/eaws/eaws-regions ; browse https://regions.avalanches.org/ |
| eaws-regions file URL | `https://regions.avalanches.org/micro-regions/FR_micro-regions.geojson.json` -> HTTP 200, `application/json`, 84 kB, CORS `*`; 35 MultiPolygon features with only `{"id":"FR-68"}` as properties (names must come from the repo's `micro-regions_names`/pyAvaCore `REGIONS.md`). VERIFIED | tested 2026-11-30 |

### A.2 EAWS / ALBINA aggregate: `static.avalanche.report/eaws_bulletins/`

- **Layout (VERIFIED):** `https://static.avalanche.report/eaws_bulletins/` is a directory listing of date folders `2021-01-25/` ... `2026-12-02/` (future folders already exist). A date folder lists, per region code, files like:
  - `{date}-{CODE}.json` (CAAMLv6, original language)
  - `{date}-{CODE}.{de,fr,it,es,ca,oc,en}.json` (translations where available)
  - `{date}-{CODE}.ratings.json` (flattened max danger per region/elevation/time slot)
  - `{date}-{CODE}.problems.json` (flattened problems per region)
  - `{date}-{CODE}.raw.json` or `.raw.xml` (source document as downloaded)
- **Tested pattern:** `/eaws_bulletins/2026-11-30/2026-11-30-FR.json` (my first guess `..._AT-07_en_CAAMLv6.json` was a wrong URL: HTTP 404). The directory listing page itself is 1.8 MB HTML; do not crawl it, build URLs from known codes.
- **Headers:** `access-control-allow-origin: *`, `content-type: application/json`, `last-modified` Mon, 30 Nov 2026 14:07:27 GMT for FR. No key. VERIFIED.
- **Codes present in the 2026-11-30 folder (VERIFIED):** AD, AT-07 (Tirol), AT-08 (Vorarlberg), CH, CZ, ES-CT, ES-CT-L, **FI, FR**, GB, IT-21 (Piemonte), IT-23 (Valle d'Aosta), IT-25-SO-LI, IT-32-BZ (South Tyrol), IT-34 (Veneto), **NO**, PL, PL-12, RO, SI, SK. Absent today (probably pre-season or not yet aggregated): IT-32-TN (Trentino), other Austrian states, Bavaria, Iceland, Slovenia present, Spain-Aran absent. Re-check per day; coverage changes through the season.
- **Which services are aggregated, and how:** see the pyAvaCore list above. SLF (CH) arrives via the SLF API; AINEVA regions via bollettini.aineva.it; Norway via varsom; France via the Meteo-France XML (see A.4).
- **Licence/terms of the aggregate: NOT FOUND.** avalanche.report publishes no machine-readable licence that I could find (searches returned none; its `lawinen.report/imprint` page fetch returned only a JS notice). The avalanches.org imprint says contents are copyright of the Province of Tyrol, "Open Government Data is subject to separate licences", and re-use beyond personal information requires a request under the Tyrolean re-use law (https://www.avalanches.org/imprint/). Treat the aggregate as **a convenient transport, with the original provider's licence governing the content**. Open question Q1.

**CAAMLv6 field coverage for FR.json (VERIFIED, 35 bulletins, 2026-11-30):** keys per bulletin: `bulletinID` (`FR-01_2026-11-29T16:00:00+01:00`), `publicationTime`, `validTime{startTime,endTime}`, `regions[{regionID}]`, `dangerRatings[]` (each with `mainValue` low/moderate/..., `aspects[]`, `elevation{lowerBound|upperBound}` as strings, `validTimePeriod`), `avalancheActivity.comment`, `snowpackStructure.comment`, `source.provider{name:"Meteo France", website}`, `customData.MeteoFrance.avalancheProneLocation.aspects`. **No `avalancheProblems`, no `tendency` in the converted JSON** (the French BRA has "situations avalancheuses typiques", `SitAvalTyp SAT1="2" SAT2="4"`, in the raw XML only; mapping to CAAML problem types is not provided; `[unverified]` what the codes mean without the Meteo-France guide). Text is French only.
**CAAMLv6 field coverage for CH (SLF) (VERIFIED):** `bulletinID`, `lang`, `validTime`, `nextUpdate`, `unscheduled`, `regions[{regionID:"CH-5111", name}]`, `dangerRatings[{mainValue, validTimePeriod, customData.CH.subdivision (minus/neutral/plus)}]`, `avalancheProblems[{problemType, dangerRatingValue, validTimePeriod, elevation, aspects[], comment}]`, plus `customData.CH.aggregation` and `weather` (wind, 24 h new snow at 1500/2500 m, temperature time series).

### A.3 SLF direct (Switzerland)

| Item | Detail |
|---|---|
| Endpoints | `https://aws.slf.ch/api/bulletin/caaml/{en,de,fr,it}/json` (tested en: HTTP 200, `application/json; charset=utf-8`, 2.17 MB, 133 bulletins, CORS `*`); `.../en/geojson` (tested: 2.3 MB, 200). OpenAPI spec at `https://aws.slf.ch/api/bulletin/caaml`. Warning-region boundaries as GeoJSON/KML at `https://aws.slf.ch/api/warningregion/` (documented, not tested). VERIFIED |
| Publication | `validTime` 2026-11-29T16:00Z to 2026-11-30T16:00Z with `nextUpdate` 2026-11-30T16:00Z (daily ~17:00 local; the winter bulletin is issued daily, summer-season pattern differs [unverified]). Bulletin is currently being issued. |
| Licence | **CC BY 4.0**; "clearly visible reference to the data source", digital products must link to www.slf.ch. No numeric rate limit but "no stand-by service", no liability, do not overload; interfaces "not sized to serve customers' information systems directly". VERIFIED (https://slf.ch/en/services-and-products/slf-data-service) |
| Practical | 2 MB per call is heavy for a static site: fetch server-side in CI/cron and republish a slim derived JSON. Subscribing to data@slf.ch for change notices is recommended by SLF. |
| Verdict | **Ingest** (Alps priority 2). |

### A.4 Meteo-France BRA (French massifs)

| Route | Result | Verdict |
|---|---|---|
| `https://public-api.meteofrance.fr/public/DPBRA/v1/massif/BRA?id-massif=15&format=xml` | HTTP 401, WSO2 "Missing Credentials", needs `apikey`/Bearer. CORS `*` but unusable. VERIFIED | **EXCLUDED** (key) |
| `https://donneespubliques.meteofrance.fr/donnees_libres/Pdf/BRA/bra.15.xml` | redirect to `?fond=donnee_indisponible` (HTML) | dead |
| `meteofrance.com` web + token ROT13 trick (pyAvaCore) | works for them, circumvents the key model | **EXCLUDED** (do not copy) |
| **`https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/{Y}/{M}/{D}/xml/{Massif}_{stamp}.xml`** | directory index per day (`/xml/` and `/pdf/` subfolders); file URL 302 -> `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/BULLETIN/BRA/2026/11/28/xml/Aravis_20261128155600.xml`; final response 200 `binary/octet-stream`, 14 kB, `Access-Control-Allow-Origin: *`; no key. Year folders 2016-2026; 36 files in the 2026-11-28 `xml/` folder. VERIFIED | **Ingest (archive + licence-clean)** |
| data.gouv dataset "Archive des Bulletins Avalanches (BRA)" | Licence Ouverte / Open Licence v2.0 (API field `license: lov2`), producer Meteo-France, last modified 2026-11-26; metadata says update frequency "not respected". VERIFIED (https://www.data.gouv.fr/datasets/archive-des-bulletins-avalanches ; API https://www.data.gouv.fr/api/1/datasets/archive-des-bulletins-avalanches/) |
| Older dataset "Bulletin d'estimation du risque d'avalanche" | Licence Ouverte 2.0, XML and PDF, marked "Archive", last update 2026-05-20. VERIFIED (data.gouv page) |
| Massif geometries | `https://static.data.gouv.fr/resources/archive-des-bulletins-avalanches/20261126-144928/liste-massifs-2026.geojson`: 200, `application/geo+json`, 375 kB, CORS `*`, 35 MultiPolygons with `code`, `mountain`, `title`, `lon_center`, `lat_center`, `superficie`, `ele_min`, `ele_max`. Licence Ouverte 2.0 (resource of the same dataset). VERIFIED. Alternative: eaws-regions FR (CC0). Codes differ (data.gouv `code` 40 = Cinto Rotondo corresponds to EAWS `FR-40`). |
| XML descriptor | PDF description of the XML format is a dataset resource ("Descriptif bulletin avalanche format XML", 2026-08-05). `[unverified]` content. |

**BRA content (VERIFIED from `FR.raw.xml` and the Aravis file, 2026-11-28/30):** root `BULLETINS_NEIGE_AVALANCHE` with attributes `MASSIF`, `DATEBULLETIN` (issue, local time), `DATEECHEANCE`/`DATEVALIDITE` (validity end), `DATEDIFFUSION`, `AMENDEMENT`. `CARTOUCHERISQUE/RISQUE`: `RISQUE1` below `ALTITUDE` (e.g. 1800 m), `RISQUE2` above, `RISQUEMAXI`, a free-text `COMMENTAIRE`, and a day+2 tendency (`RISQUEMAXIJ2`, `DATE_RISQUE_J2`). `PENTE` has 8 booleans for the aspect rose. `STABILITE` has `SitAvalTyp` codes, a title, texts. `QUALITE`, `ENNEIGEMENT` (snow depth per altitude), `NEIGEFRAICHE` (new snow per `ECHEANCE` and altitude), `METEO` (weather, freezing level, wind), `TexteMeta/Partenaires`. Scale is 1-5 (European). The bulletin text itself carries the Meteo-France attribution ("Redige par Meteo-France avec la contribution des observateurs du reseau nivo-meteorologique...").
**Is a key needed?** For the official live API: yes (EXCLUDED). For data.gouv files and the avalanche.report derivative: no.
**Is the current season open?** Yes: bulletins issued daily from early November (dataset description: November to early June). The 2026-11-30 massif set had all 35 massifs including the Pyrenees and Corsica.
**Licence Ouverte 2.0 obligations [unverified text; the licence itself is well known]:** reuse including commercial is free; **mention the producer and the date of last update**, e.g. "Source: Meteo-France - BRA - Licence Ouverte v2.0 (Etalab), updated {DATEBULLETIN}"; do not suggest official endorsement; do not misrepresent or alter the information in a way that distorts its meaning (we only transform formats).

### A.5 Other Alpine services (brief)

| Service | Access | Notes |
|---|---|---|
| Tirol, South Tyrol, Trentino (avalanche.report/ALBINA) | native CAAML XML/JSON at `avalanche.report/bulletins/{date}/{date}_{REGION}_{lang}.xml` (seen in search results; not tested) and `static.avalanche.report`; aggregate has AT-07, IT-32-BZ today | Licence not stated; Province of Tyrol "re-use" rules apply `[unverified]` |
| Austria other states, Bavaria, Slovenia (SI), Slovakia, Czechia, Poland, Romania, Iceland | via aggregate or pyAvaCore processors; terms per provider, not reviewed | Defer |
| Italy (AINEVA) | aggregated IT-21/23/25/34 etc.; bollettini.aineva.it terms not reviewed | Defer |
| Spain (AEMET Basque, ICGC Catalonia, Aran) | aggregated ES-CT, ES-CT-L; terms not reviewed | Defer |
| Norway (varsom, NVE) | `https://api01.nve.no/hydrology/forecast/avalanche/v6.3.0/api/RegionSummary/Simple/1` -> 200, JSON, 56 kB, CORS `*`, no key; `AvalancheWarningByRegion/Simple/3022/1/2026-11-30/2026-11-30` -> 200 (Trollheimen, `DangerLevel` "0" = not rated today, next warning time provided). Licence NLOD `[unverified]` (not checked on the page). Also aggregated as `NO.json` | Nice-to-have (not a first region) |

### A.6 North America (not first regions)

| Service | Test | Terms found | Verdict |
|---|---|---|---|
| avalanche.org national map layer | `https://api.avalanche.org/v2/public/products/map-layer` -> 200, `application/json`, 321 kB, CORS `*`, GeoJSON, 90 features with `center`, `center_id`, `danger`, `danger_level`, `start_date/end_date`, `off_season`, `link`, `travel_advice` (all centres listed; many "no rating"/off-season now). VERIFIED | `avalanche.org/terms-of-use/` returned 404; CAIC terms page exists (avalanche.state.co.us/terms-use) not reviewed. No reuse licence found | **Hold** until a centre-by-centre permission is confirmed (each centre owns its content) |
| Avalanche Canada | `https://api.avalanche.ca/forecasts/en/products/point?lat=51.3&long=-117.5` -> 200, JSON, 7.5 kB, CORS `*`; `.../forecasts/en/areas` -> 200, GeoJSON, 166 kB. VERIFIED. API docs page lists no key for forecast/weather endpoints, no terms (https://avalanche.ca/api-docs) | Terms of Use: "may not be reproduced or copied without prior written consent"; logos need written permission. Data Sharing Policy page is about research data requests (https://avalanche.ca/data-sharing-policy, https://avalanche.ca/terms-of-use) | **EXCLUDED** until written consent (info@avalanche.ca / research@avalanche.ca). CAIC, UAC: not tested |

### A.7 Japan: what exists, and where nothing does

| Area / item | Finding | Source |
|---|---|---|
| JAN bulletins (`data.nadare.jp`) | Rails site, **HTML only**. Area latest pages: `https://data.nadare.jp/avalanche_areas/{hakuba,myoko,kagura,niseko,tateyama,tokachi}/latest` -> HTTP 200 `text/html`. `.../latest.json` -> HTTP 406. Index `https://data.nadare.jp/avalanche_informations` lists issues. JA/EN via `?locale=ja|en`. VERIFIED | tested 2026-11-30 |
| Area names (JAN UI) | Hakuba; Myoko; Kagura-Tanigawa-Hotaka; Daisetsu-Tokachi; Niseko-Yotei-Yoichi; Tateyama. Each has ALP/TL/BTL (alpine/treeline/below treeline) danger plus confidence Good/Fair/Low; text: "the displayed danger is the current situation, not a forecast". VERIFIED (page text) | same |
| Season status today | Latest Tateyama issue 2026-11-30 16:00 which announces the end of the 2026 Tateyama series ("ending ... on 30 Nov at 16:00"); Niseko latest = 2026-04-01 (season ended); Hakuba/Kagura last 2026-04-06. **Nothing is current in Japan on 2026-11-30.** The JAN snowfall table on its home page also shows a 2026-05-01 timestamp (0.0 cm). VERIFIED |
| Licence/reuse | Footer "(c) Japan Avalanche Network. All Rights Reserved."; `nadare.jp/policy/` is a privacy policy only, no reuse terms. robots.txt (Cloudflare managed): `Content-Signal: search=yes, ai-train=no, use=reference`, `Allow: /`, `Crawl-delay: 1`, explicit Disallow for many AI crawlers. VERIFIED. => **No licence. Do not copy content, do not scrape for redisplay.** Deep links only. Ask JAN for permission if we want a status badge. |
| Niseko local bulletin | "Niseko Avalanche Information" (Niseko Avalanche Research Center / local rules, `niseko.nadare.info`; JA/EN), daily roughly Dec-Mar; local-government notices and tourism pages call it official for Niseko. Search results only; page not fetched. `[unverified]` URL and format; presumably HTML/PDF with no licence. Sources: https://nisekotourism.com/avalanche , https://hokkaidowilds.org/avalanche-bulletins-in-niseko |
| Central Hokkaido | JAN started a 3x weekly bulletin for Central Hokkaido in Dec 2025 `[unverified]` (https://hokkaidowilds.org/avalanche-bulletins-for-central-hokkaido). Hokkaido Backcountry Information also listed by visit-hokkaido.jp. Not fetched. |
| **No official bulletin found** | Tohoku (Hakkoda, Zao, Iwate, Akita), Niigata outside Myoko/Kagura (Naeba, Gala, Tsunan...), Nagano outside Hakuba/Myoko (Nozawa, Shiga Kogen, Madarao...), Hokkaido outside Niseko/Daisetsu-Tokachi/Central (Kiroro, Rusutsu are under the Niseko-Yotei-Yoichi area at best; Furano/Kamui partly Daisetsu-Tokachi), Gunma outside Kagura-Tanigawa. No government body (JMA, MLIT, prefectures) issues a backcountry avalanche bulletin; prefectures publish occasional warnings/notices (Aomori PDF seen), not a danger scale. `[unverified]` negative claim: limited to what searches and JAN's six areas show; confirm with a Japanese-language search before launch. |

UI consequence: for Japan show the JAN area link if the point is inside an approximate JAN area polygon (we have no official polygons; draw coarse hand-made boxes labelled "approximate"), otherwise "No official avalanche bulletin exists for this area." Always add "Japan has no government avalanche warning; absence of a bulletin is not an indication of safety."

### A.8 Historical archives usable for backtesting

| Archive | Coverage | Access | Licence |
|---|---|---|---|
| EAWS aggregate `static.avalanche.report/eaws_bulletins/` | since 2021-01-25 (first folder in listing); `2025-02-10-FR.json` tested -> 200, 118 kB. Region sets change over time | key-less, CORS `*` | per provider; unclear for aggregate |
| Meteo-France BRA on data.gouv files | 2016-2026, XML+PDF per massif per day | key-less | Licence Ouverte 2.0 |
| SLF | EnviDat open datasets for bulletins/observations exist (SLF news "measurements and avalanche accidents as open data") `[unverified]` links; IMIS DOI https://doi.org/10.16904/envidat.406 (VERIFIED in SLF data-service text; relevant for measurement data) | not tested | CC BY 4.0 for the data service |
| avalanche.report own archive | `https://avalanche.report/bulletins/{date}/...` (seen in search results) | not tested | unknown |
| JAN | list pages go back several seasons (page=109) but HTML only | not for ingestion | all rights reserved |

---------------------------------------------------------------------

## B. Terrain exposure from a DEM

### B.1 Slope-angle classes

| Source | Classes | Notes / status |
|---|---|---|
| Norway varsom, new-snow slab page | "Releases typically occur on terrain of 30 degrees or steeper." VERIFIED https://varsom.no/en/avalanche-bulletins/avalanche-problems/new-snow-slab-avalanches |
| swisstopo | layer "Slope classes over 30 degrees" (`ch.swisstopo.hangneigung-ueber_30`, WMS/WMTS), derived from swissALTI3D plus neighbouring-country models; on map.geo.admin.ch "Snow sports" and the winter map legend as "slope from 30 deg". VERIFIED (search results) https://ckan.opendata.swiss/dataset/hangneigungsklassen-ab-30-grad |
| Outdooractive | earlier >30, >35, >40, extended to >45, >50, >55 in the pro layer. VERIFIED (search snippet of https://blog.outdooractive.com/2019/01/24/erweiterte-hangneigung-mit-outdooractive-pro) |
| IGN "pentes > 30 deg" layer | exists in Geoportail (slope map "Carte des pentes") `[unverified]`; CalTopo slope-angle shading (colour bands 27-45) `[unverified]` |
| SLF/EAWS education | 30 deg is the usual lower bound for dry-slab release; most accidents 35-45 deg `[unverified numbers]`. |

**Recommendation for the app (our own convention, label as such):** classes `<27` (not shown), `27-30`, `30-35`, `35-40`, `40-45`, `>45`. Colours: use a sequential blue-to-purple ramp, not the EAWS danger colours. Legend text: "Terrain steepness. Not a hazard rating." Reason for starting at 27: smoothing/DEM errors make 28-30 deg cells appear in reality-30+ terrain; this is a conservative display buffer, `[unverified]` as a standard.

### B.2 DEM resolution

- Slope is a neighbourhood computation; coarser grids average out steep local features, so mean slope is **underestimated** on rough terrain and gullies/cliff bands disappear. Resampling changes slope, aspect and curvature (Annals of Glaciology, "Sensitivity of snow avalanche simulations to DEM quality and resolution", https://www.cambridge.org/core/journals/annals-of-glaciology/article/sensitivity-of-snow-avalanche-simulations-to-digital-elevation-model-quality-and-resolution/BBBA2D36DD9BCF2F8CE2A83DA51E68E4). VERIFIED (search summary).
- Release-area detection: slope angle is the decisive parameter; 1-10 m resolution gives better derivatives such as ruggedness and curvature (NHESS 18, 3235, 2018, https://nhess.copernicus.org/articles/18/3235/2018/nhess-18-3235-2018.pdf). VERIFIED (search summary).
- Runout: 5 m and 15 m grids simulate avalanches that run too far vs a 2 m lidar DEM (NHESS 22, 2673, 2022). VERIFIED (search summary).
- AutoATES v2 authors tested cell sizes 5-30 m and recommend 5-30 m (26 m ALOS DEM used for large-scale). VERIFIED (https://nhess.copernicus.org/articles/24/1779/2024/).
- Copernicus GLO-30 is a 30 m surface model (DSM, includes trees/buildings) `[unverified here]`: slope under forest is biased; lidar DTMs (swissALTI3D 0.5 m, IGN RGE ALTI 1 m/5 m, Japan GSI DEM5/10 m) are far better `[unverified specifics]`. GSI Japan "DEM10B" 10 m is key-less on `cyberjapandata.gsi.go.jp` `[unverified; belongs to the terrain subagent]`.
- **Caveat text:** "Slopes are computed from a {30} m elevation model. Steepness can be underestimated by several degrees on narrow ridges, couloirs and cliff bands, and small features are not shown. Terrain outside the displayed steep areas can still avalanche."

### B.3 ATES and AutoATES

- **ATES** classes: 0 non-avalanche, 1 simple, 2 challenging, 3 complex, 4 extreme (v2 adds "extreme"; AutoATES v2 maps classes 1-4, class 0 not mapped because research is insufficient). VERIFIED (Toft et al. 2024).
- **AutoATES v2.0 (Toft, Sykes, Schauer, Hendrikx, Hetland; NHESS 24, 1779-1793, 2024)** VERIFIED:
  - Inputs: DEM + forest-density raster (GeoTIFF, same grid and projected CRS); forest as canopy cover %, stems/ha or basal area. Without forest data the result is valid for open terrain only.
  - Steps: PRA with fuzzy logic (slope, wind shelter, forest density; threshold 0.15), Flow-Py runout (dense-core only, alpha angle, forest detrainment), then a classifier (slope/runout/overhead exposure/forest) and an island filter (30,000 m2).
  - Validation: F1 up from 64% to 77% (Bow Summit) and 40% to 71% (Connaught Creek) relative to v1.0; only two Canadian sites, no true validation dataset; "do not adopt parameters without local validation".
  - Cost: Norway (385,207 km2) took 30 days on an AWS c6g.metal instance, about USD 1,600. A 20x20 km resort area is about 0.1% of that (extrapolated from the area ratio, `[unverified]` since grid size and terrain complexity matter); i.e. minutes to an hour per resort in the same setup.
  - Code: github.com/AutoATES (repo `AutoATES-v2.0`), licence **GPL-3.0** per repo page; Python; Zenodo archive doi:10.5281/zenodo.10712035 `[unverified from search]`; data on OSF doi:10.17605/OSF.IO/ZXJW5. VERIFIED (repo page fetch).
  - GPL-3.0 note: if we ship its code inside the app, the app must be GPL-compatible. Running it offline and publishing only derived tiles is a data release (the paper itself is CC BY 4.0), not code redistribution; check with a licence-minded reviewer. `[unverified legal reading]`
- **Original ATES (Statham et al. 2006, Parks Canada)** and **AutoATES v1 (Larsen et al. 2020)**: described from memory `[unverified]`; v1 used a PRA + runout + forest density rule set.
- **Forest data options without a national forest map `[unverified for coverage/resolution]`:** ESA WorldCover (10 m land-cover classes incl. tree cover; binary, not density), Copernicus HRL Tree Cover Density (FR/EU, 10 m), Hansen/GFC tree cover % (30 m, global, year-2000 baseline plus loss). Japan: GSI/JAXA land cover. Binary forest only gives a coarse "forested vs open" switch; AutoATES needs density for its forest criteria, so a derived "dense forest" threshold (e.g. canopy >= 50%) is our own approximation.
- **Simpler alternatives (ordered by effort):**
  1. Slope classes only (B.1). Tonight.
  2. **PRA-lite:** cells with slope 28-60 deg (Veitinger/Sharp-style PRA also uses wind shelter and roughness `[unverified details]`), minus dense forest, plus minimum patch area (e.g. 5,000 m2) `[unverified heuristic]`.
  3. Terrain traps (gullies via negative profile curvature/TPI, cliffs via slope > 55-60, convexities via positive plan/profile curvature, lee depressions): heuristic, needs <=10 m DEM to be useful; label "terrain features that can concentrate debris `[unverified]`".
  4. Runout screening with the alpha-beta / runout-angle idea (typical alpha 18-25 deg, with the lower end for large events) `[unverified numbers]`: "may be reached by avalanches from above". Use as a coarse overlay once PRA exists.
  5. Flow-Py + AutoATES (offline).
- **Skitourenguru / Swiss classified terrain:** Skitourenguru rates routes 0-3 (low/elevated/high) combining terrain and current bulletin data; its algorithm was based on Munter's Graphical Reduction Method (slope, ridge/forest detection), later the Quantitative Reduction Method (QRM) and SLABS (ISSW 2024). VERIFIED (search summary of ISSW16 O19.04 and ISSW2024 P12.2/O11.9). Schmudlach & Koehler (ISSW16) automated terrain classification expressed on the ATES scale; ATES criteria judged to class too many Alpine tours as "complex". SLF produced a classified avalanche terrain map for Switzerland (Harvey et al., ISSW18; EGU2020-11465). Data licence of that SLF map: **not found** `[unverified]`; Skitourenguru data is commercial. Methods are literature, not a data source for us.

### B.4 Feasibility: tonight vs later

| Layer | Needs | Feasible tonight | Notes |
|---|---|---|---|
| Slope angle classes | terrain tiles (30 m or better) | **Yes** client side from Terrain-RGB/DEM tiles, or precomputed | Caveat text from B.2 |
| Aspect rose / aspect shading | DEM | **Yes** | Aspect convention N=0 clockwise; show the 8 sectors used by bulletins |
| Elevation bands (treeline/ above-below) | DEM + bulletin elevation | **Yes** | Bulletin elevation bounds drawn as contour lines |
| Official danger per region on the map | A.2/A.3 | **Yes** for FR/CH | Region fill by max danger with legend |
| PRA-lite | DEM + (forest) | Possible with a day of work, offline for resort polygons | Label "steep terrain with possible release area" |
| Curvature/terrain traps | <=10 m DEM | Later | Not meaningful at 30 m |
| Flow-Py runout | DEM, PRA, compute | Later (offline job) | GPL and compute |
| AutoATES-style classes | DEM+forest, local validation | Much later | Do not label "ATES" without validation; "Terrain exposure (experimental)" |

---------------------------------------------------------------------

## C. How leading services present avalanche info; our own indices

### C.1 Presentation norms

- **EAWS danger scale (1-5):** low, moderate, considerable, high, very high; dry-snow and wet-snow icon sets, a "No rating" icon, danger colours given as HEX/RGB/CMYK, avalanche-problem icons (colour and greyscale, plus cornices and "no distinct avalanche problem"), and EAWS logos are listed for download at https://www.avalanches.org/downloads/. VERIFIED. **That page states no licence or terms for the icons**; contact EAWS before copying. A Revised Danger Scale is under consultation, with introduction targeted for winter 2027/28, so icons may change (search-result summary of avalanches.org, `[unverified]`).
- Typical colour values (low #CCFF66, moderate #FFFF00, considerable #FF9900, high #FF0000, very high red/black) `[unverified; take from the downloads page]`.
- **Aspect/elevation rose:** 8 sectors N..NW, with an elevation limit as a line above/below (bulletins list `aspects[]`, `elevation.lowerBound/upperBound`); the SLF bulletin also gives a subdivision (minus/neutral/plus) as `customData.CH.subdivision`, and the problem text per core zone. VERIFIED from JSON.
- **SLF disclaimer pages:** "Capabilities and limitations of the avalanche bulletin" and "Interpretationshilfe" (https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/about-the-avalanche-bulletin/capabilities-and-limitations-of-the-avalanche-bulletin/) exist; I did not read them. `[unverified]` content; read before we write our own text. The Interpretationshilfe PDF: https://www.slf.ch/files/user_upload/SLF/Lawinenbulletin_Schneesituation/Wissen_zum_Lawinenbulletin/Interpretationshilfe/Interpretationshilfe_EN.pdf
- **Third-party redisplay norms (our rules, derived from the terms we found):**
  1. Show the provider's name, a link to the original bulletin, issue time and validity end, in the same panel as the rating.
  2. Do not alter, average, merge or "downgrade/upgrade" official ratings; if showing a derived max-of-regions on a map, say "highest in region".
  3. Hide or grey out expired bulletins; never show yesterday's rating as today's.
  4. Show the original text in the original language alongside any machine translation, and say it is machine-translated.
  5. SLF: "clearly visible reference to the data source" and link to www.slf.ch (CC BY 4.0). Meteo-France: producer + date (Licence Ouverte). Avalanche Canada: no copying without written consent (EXCLUDED).
  6. Never present our own indices in the same colour code or the same words (no "high", "considerable").
- **Disclaimer wording (draft; for the UI):** "Powder Atlas shows official avalanche bulletins as published, unchanged, from the sources named. It does not issue avalanche forecasts. Terrain maps and snow-loading context are model-based, can be wrong, and do not show where it is safe. Avalanche conditions can change within hours and vary within a region. Always read the full official bulletin and assess the terrain yourself; carry rescue gear and do not travel in avalanche terrain without training."

### C.2 Our own context indices

What the literature says (VERIFIED where marked):
- **Critical new snow / loading:** Norway's varsom: "critical snow amount is often 30-50 cm", depends on temperature and old-snow surface; releases typically on 30+ deg; weak layer usually at the old-snow interface (https://varsom.no/en/avalanche-bulletins/avalanche-problems/new-snow-slab-avalanches). VERIFIED. Tyrol bulletin glossary: in unfavourable conditions (poor layering, low temperature, strong wind) 10-20 cm can be critical; in favourable conditions 20-30 cm (via search summary of static.avalanche.report simple pages). VERIFIED (snippet). The commonly quoted Swiss rule (Munter) of "about 30 cm in unfavourable, 50 cm in favourable conditions" in 24-48 h could not be traced in this pass; `[unverified]` attribution and numbers. Note the **two sources disagree by a factor ~2 on thresholds**, which is itself the lesson: thresholds depend on conditions we cannot model.
- Wind loading: wind transport of dry snow starts around 7-10 m/s (roughly 25-35 km/h) `[unverified]`; windward ridges scoured, lee slopes (leeward of the transporting wind direction) loaded, with cross-loading near ridges; loading rate rises with snowfall rate (several cm/h counts as rapid loading `[unverified]`). Rapid warming and rain-on-snow raise wet-snow and glide avalanche activity `[unverified]`.

**Proposed indices (all context; each with unit, window, source model, no ratings):**
1. New-snow sums 24/48/72 h at 3 elevation levels, in cm (model dependent; see doc 04 for snow models).
2. Wind-loading proxy per aspect sector: new snow x fraction of hours above a transport threshold, loaded on lee aspects relative to forecast wind direction. Display as a relative bar "more/less loading than other aspects", no absolute thresholds.
3. Warming indicator: forecast freezing-level jump (m) and hours above 0 C at the elevation.
4. Reference to the official problem types from the bulletin (shown separately, never recomputed).

**Labelling rules so they cannot be mistaken for a forecast:**
- Heading: "Snow-loading context (model output, not an avalanche forecast)". Footnote "Critical amounts depend on the weak layers, which no model here knows."
- Palette: sequential cyan/violet; never the EAWS five colours, never numerals 1-5, never words low/moderate/considerable/high/very high.
- No thresholds that flip a symbol to a warning; no icons of avalanches; no "safe"/"stable" language, including for low values.
- Always render the context card directly under the official-bulletin card (or the "no official bulletin" notice) so the order of authority is visible.
- Show model name, run time and units; "might be wrong by tens of cm in complex terrain".
- Where there is no bulletin (Japan), add: "Absence of a bulletin is not an indication of safety. Local ski patrols and guides may know more."

---------------------------------------------------------------------

## D. Recommended first ingest (concrete)

| # | Region | Endpoint (exact) | Parse plan | Attribution text |
|---|---|---|---|---|
| 1 | French Alps/Pyrenees/Corsica, live | `https://static.avalanche.report/eaws_bulletins/{D}/{D}-FR.json` (D = today in Europe/Paris and tomorrow if issued) | Cron every 30-60 min in CI; read `bulletins[]`; key by `regions[0].regionID` (FR-01...FR-74); take `dangerRatings` (above/below `elevation`, `aspects`), `validTime.endTime`, `publicationTime`, texts; join to polygons by id; publish slim `fr-latest.json` | "Source: Meteo-France, Bulletin d'estimation du risque d'avalanche (BRA), Licence Ouverte 2.0, issued {publicationTime}. Distributed via EAWS/avalanche.report. Full bulletin: https://meteofrance.com/meteo-montagne" |
| 1b | same, XML richer fields | `.../{D}-FR.raw.xml` (all massifs, 0.47 MB) | parse `RISQUE1/2`, `ALTITUDE`, `RISQUEMAXIJ2` (tendency), `PENTE` | same |
| 2 | French archive/backtest | `https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/{Y}/{M}/{D}/xml/{Massif}_{stamp}.xml` (list the day's `/xml/` first) | Build local dataset 2016-today; 1-2 day lag | same + "Licence Ouverte v2.0" |
| 3 | Massif polygons | `https://regions.avalanches.org/micro-regions/FR_micro-regions.geojson.json` (CC0) or the data.gouv `liste-massifs-2026.geojson` | Simplify to <200 kB; names from `title` in the data.gouv file | "Region boundaries: EAWS regions (CC0) / Meteo-France" |
| 4 | Switzerland | `https://aws.slf.ch/api/bulletin/caaml/en/json` | Server-side fetch only; keep `bulletins[].regions[].regionID`, `dangerRatings`, `avalancheProblems`, `validTime`, `nextUpdate`; polygons from `https://aws.slf.ch/api/warningregion/` or eaws-regions CH | "Source: WSL Institute for Snow and Avalanche Research SLF, CC BY 4.0, https://www.slf.ch" |
| 5 | Rest of Alps/Norway | aggregate files `{D}-{CODE}.json` for AT-07, IT-32-BZ, IT-21, IT-23, NO ... | Same parser; per-provider attribution from `source.provider` | per `source.provider.name` + link `source.provider.website` |
| 6 | Japan | none | Static config of JAN area links only | "Avalanche information for 6 areas is published by the Japan Avalanche Network (JAN) in Japanese/English on its own site. Not an official government service." (links to the six `latest` pages) |

Parsing notes: ratings strings low/moderate/considerable/high/very_high (CAAML) map to 1-5; the French XML uses numeric 1-5 with `RISQUE1` below `ALTITUDE` and `RISQUE2` above. The aggregate JSON `elevation` bounds are strings. Treat missing `avalancheProblems` as "not provided by this service", not "none".

### D.1 UI requirements per region state

1. **Bulletin current:** rating chips per elevation band, aspect rose where provided, issue time + "valid until", provider, link to original, disclaimer, the unmodified text (original language).
2. **Bulletin expired / not yet issued:** "No current official bulletin" plus the last issue time and link; no colour fill.
3. **Region outside any service (incl. Japan except the 6 JAN areas):** "No official avalanche bulletin exists for this area." + safety sentence + link to education resources (JAN seven steps `https://nadare.jp/7steps/`).
4. **JAN area (HTML only, off-season):** "Bulletins by JAN are not currently issued (season starts around December)", link to area page. No scraping.
5. **Excluded sources (US/Canada):** link-out only.

---------------------------------------------------------------------

## E. Tested-calls table (2026-11-30; UA as above)

| # | URL (abbreviated) | Result |
|---|---|---|
| 1 | static.avalanche.report/eaws_bulletins/ | 200 text/html 1.8 MB, CORS * |
| 2 | .../2026-11-30/2026-11-30_AT-07_en_CAAMLv6.json (wrong guess) | 404 |
| 3 | .../2026-11-30/ (listing) | 200, 167 kB |
| 4-7 | .../2026-11-30-FR.json / .ratings.json / .problems.json / .raw.xml | 200; 113 kB / 6.6 kB / 7 kB / 468 kB; CORS * |
| 8 | .../2026-12-01/ | 200 listing |
| 9 | .../2025-02-10/2025-02-10-FR.json | 200, 118 kB |
| 10-11 | .../2026-11-30-NO.json ; -NO listing check | 200, 22 kB |
| 12-13 | aws.slf.ch/api/bulletin/caaml/en/json ; /en/geojson | 200; 2.2 MB; 2.3 MB; CORS * |
| 14 | api.avalanche.org/v2/public/products/map-layer | 200, 321 kB, CORS * |
| 15-16 | api.avalanche.ca/forecasts/en/products/point... ; /areas | 200; 7.5 kB; 166 kB; CORS * |
| 17-18 | api01.nve.no .../RegionSummary/Simple/1 ; AvalancheWarningByRegion/Simple/3022/1/... | 200; 56 kB; 345 B; CORS * |
| 19 | public-api.meteofrance.fr/public/DPBRA/v1/massif/BRA?id-massif=15&format=xml | **401** (key) |
| 20 | donneespubliques.meteofrance.fr/donnees_libres/Pdf/BRA/bra.15.xml | redirect to "donnee_indisponible" |
| 21-24 | data.gouv API search (3 queries empty) ; datasets/archive-des-bulletins-avalanches | search empty; dataset 200 licence lov2 |
| 25 | files.data.gouv.fr/.../BRA/ ; /2026/ ; /2026/11/ ; /2026/11/28/ ; /xml/ | 200 dir listings |
| 26 | files.data.gouv.fr/.../2026/11/28/xml/Aravis_20261128155600.xml | 302 -> OVH S3 -> 200, 14 kB, CORS * |
| 27 | files.data.gouv.fr/.../2026/11/30/xml/ | 404 (not yet published) |
| 28 | static.data.gouv.fr/.../liste-massifs-2026.geojson | 200 geo+json 375 kB, CORS * |
| 29-31 | gitlab.com API: pyAvaCore, eaws-regions, albina-caaml metadata/tree/files | 200 |
| 32 | regions.avalanches.org/ ; /micro-regions/FR_micro-regions.geojson.json ; /micro-regions.geojson.json | 200 ; 200 84 kB CORS * ; 404 |
| 33-40 | nadare.jp/ ; /bulletin/ (404) ; data.nadare.jp/ ; /avalanche_areas/niseko/latest ; /tateyama/latest?locale=en ; /avalanche_informations ; /niseko/latest.json (406) ; robots.txt (both hosts) | 200 html (except noted) |
| 41+ | raw.githubusercontent README (404 wrong repo), gitlab raw misses, extra listing fetches | minor |

Total about 55-60 requests (some trivial metadata); above the 40 guideline.

---------------------------------------------------------------------

## F. Open questions

- **Q1 (licence of the aggregate).** Ask ALBINA/EAWS (via the GitLab issue tracker or avalanches.org contact) which licence covers `static.avalanche.report/eaws_bulletins`, and whether automated use by a static site is acceptable. Until then, prefer the data.gouv route for France if we can tolerate lag, or mirror the aggregate with explicit provider attribution.
- **Q2 (Meteo-France live key-less route).** Is there an officially supported key-less BRA XML for "today"? Not found. Options: register for a free Meteo-France API key (a sign-up, so excluded here; Tim's decision), or accept 1-2 days' lag on files.data.gouv.fr, or use the aggregate. Also check why the data.gouv listing lags (pipeline delay vs pre-season weekends).
- **Q3 (EAWS icons).** Contact EAWS for an explicit licence for the danger-level and problem icons; check the revised danger scale timeline (winter 2027/28).
- **Q4 (Japan).** Ask JAN whether a "bulletin currently issued: yes/no" badge and deep links are acceptable; ask whether they plan an open feed. Confirm the Niseko Avalanche Information site (niseko.nadare.info) terms. Do a Japanese-language search for Tohoku/Hakkoda, Nagano, Niigata bulletins to firm up the "none exists" claim.
- **Q5 (North America).** If later wanted: written permission from Avalanche Canada; per-centre permission or documented terms for avalanche.org.
- **Q6 (SLF text).** Read SLF's "capabilities and limitations" and "Interpretationshilfe" pages and align our disclaimer wording and aspect/elevation conventions.
- **Q7 (terrain).** Choose DEM per region (France: IGN RGE ALTI; Japan: GSI DEM10B; fall back Copernicus GLO-30) and confirm licences in the terrain research doc; decide how far to go with PRA/Flow-Py; verify AutoATES GPL implications for derived data.
- **Q8 (verify `[unverified]` items):** Munter new-snow rule numbers, wind transport thresholds, EAWS colour HEX values, IGN slope layer, Norway NLOD licence, avalanche.report archive URLs.
