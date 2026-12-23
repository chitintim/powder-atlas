# Data licences and attribution

Checked 2026-11-30 against the code in `src/` and `web/src/` and the research notes in
`docs/research/`; rows for listed flight routes, resort facts, resort links and search links added
2026-12-23. This is a record of what we use and what each provider asks for. It is not
legal advice. Items we could not confirm are listed at the end; they are not settled.

## Code licence and data licences

- **Code:** MIT (see `LICENSE`). It covers the Python pipeline, the web app and the docs.
- **Data:** not covered by the MIT licence. Every source below keeps its own licence.
  The generated files in `web/public/data/` (forecasts, scores, avalanche context, ensemble
  outlook) are built from Open-Meteo, Météo-France and our own model; they carry the attribution
  strings shown in the tables. `registry/resorts.json`, `web/public/terrain/*.json` and
  `web/public/logistics/transfers.json` are derived from OpenStreetMap data and are offered under
  the ODbL (see the next section). `web/public/meta/resorts.json` is derived from OpenStreetMap
  data too and is offered under the ODbL. `registry/routes.json` and
  `web/public/logistics/routes.json` are adapted from Wikipedia and offered under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

### What ODbL share-alike means for our files

OpenSkiMap and OpenStreetMap data are under the Open Database Licence 1.0. If you publish a
database built from them, you must keep the credit and publish your database under the ODbL too.
We do this for the files that contain OpenSkiMap/OSM content:

- `registry/resorts.json` (ski-area names, outlines, lift and run counts, elevations)
- `web/public/terrain/*.json` (runs and lifts for the 3D view)
- `web/public/logistics/transfers.json` (road routes over OpenStreetMap data; it carries "© OpenStreetMap contributors (ODbL)" in its `attribution`)
- `web/public/meta/resorts.json` (heights and counts of runs and lifts per resort, derived from the registry and terrain files; its `attribution` field carries the credit)
- the resort forecast files `web/public/data/resorts/*.json`, because each embeds the registry
  record (name, position, elevations, outline box, ids). They carry the credit "Resort data ©
  OpenStreetMap contributors (ODbL), via OpenSkiMap" in their `attribution` (checked in
  `web/public/data/resorts/kiroro.json` and set in `src/powder_atlas/export/build.py`). The
  forecast values in them are our own model output on Open-Meteo data (CC BY 4.0).

**We offer the registry, terrain, resort-facts and road-logistics files under ODbL 1.0** (not the route
files, which are CC BY-SA 4.0, nor `origins.json`, which is built from public-domain airport data and our
own estimates). If you copy or extend them, keep the notice
("Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org,
Who's On First, © Mapterhorn") and share your version under the ODbL. The app code and the
rendered map are not covered by share-alike; they only need the credit. If you reuse a forecast
file's resort record, the same rule applies to that record. Slope PNGs, avalanche files and
ensemble outlook files hold no OpenSkiMap content (the ensemble files carry only a resort id and
band heights) and are kept in separate files so that the ODbL scope stays clear. This is the standard reading (research 06 §C6) and has not had a legal review.

## Sources used today

Column "Shown where": **Footer** = page footer on every page (`web/src/app.ts`); **About** = the
about/provenance page (`web/src/views/provenance.ts`); **Map** = the map attribution control;
**Avalanche panel** = `web/src/views/avalancheSection.ts`; **Data files** = the `attribution`
field in the JSON files.

### Weather and elevation

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| Open-Meteo forecast API (`api.open-meteo.com/v1/forecast`) and the national model data it serves: JMA (`jma_msm`), Météo-France (`meteofrance_arome_france`), ECMWF (`ecmwf_ifs025`), NOAA (`gfs_global`, `gfs_hrrr`) | Hourly forecasts for every resort, blended into our own snow model | `src/powder_atlas/fetch/` (`openmeteo.py`, `plan.py`, `blend.py`), `src/powder_atlas/export/build.py` | CC BY 4.0. The underlying services have their own licences listed at open-meteo.com/en/licence: ECMWF and NOAA are listed as CC BY / open; JMA and Météo-France have their own licence pages (not read) | "Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com" and "Forecast values are modified and combined by powder-atlas; scores and indices derived from model data of {the providers actually used} via Open-Meteo." Footer label: "Weather data by Open-Meteo.com" (link to open-meteo.com) followed by "(CC BY 4.0)" | Footer, About, Data files (`attribution` in each resort file and `index.json`) | **Free tier is non-commercial only** (no ads, subscriptions or paid tier). Limits 600/min, 5,000/h, 10,000/day, 300,000/month, by IP; shared CI hosts may be limited earlier; no uptime guarantee; no key. Cost per call is variables x models x locations / 10. Checked 2026-11-30. Research 01 §1.1 to §1.4 |
| ECMWF IFS ensemble (51 members) through the Open-Meteo Ensemble API (`ensemble-api.open-meteo.com/v1/ensemble`, model `ecmwf_ifs025`) | "Chance of fresh snow": the share of members that give a powder day, per resort, band and day. Raw member shares, not calibrated | `src/powder_atlas/fetch/ensemble.py`, `src/powder_atlas/probability/`; output `web/public/data/probability/` | Open-Meteo: CC BY 4.0, non-commercial free tier. ECMWF open data: CC BY 4.0 (Open-Meteo's licence page; ECMWF's own terms not read) | "Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com" and "Ensemble forecast: ECMWF open data (CC BY 4.0), via Open-Meteo. Probabilities are derived from it by powder-atlas (modified data)." | Ensemble block on the resort page, Data files (`attribution` in each probability file) | Same pool and limits as the forecast API. About 370 weighted calls per full run (2 variables x 51 members / 10 per location), cached 3 h, shared budget guard. Method: `docs/design/08_powder_day_probability.md` |
| Open-Meteo Historical / Historical Forecast APIs | Offline only: ML training and evaluation, not used by the site build | `src/powder_atlas/ml/fetch_openmeteo.py` | CC BY 4.0, same pool and limits | none shown (no output of these calls is published) | none | Spread long pulls over several days. Research 01 §6 |
| Open-Meteo Elevation API (Copernicus DEM GLO-90) | Sanity check of resort point elevation when building the registry | `src/powder_atlas/registry/` (see `registry/README.md`, step 3) | CC BY 4.0 (Open-Meteo); the DEM is Copernicus | Covered by the Open-Meteo line above and the Copernicus line in the unconfirmed list | About (Open-Meteo credit) | 1 call per coordinate. Research 01 §7 |

### Map, terrain and pistes

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| OpenSkiMap / OpenSkiData (`tiles.openskimap.org/geojson/*.geojson`), built from OpenStreetMap | Ski-area outlines and elevations (registry); runs and lifts (3D view) | `src/powder_atlas/registry/sources.py`, `src/powder_atlas/terrain/openskimap.py`; outputs `registry/resorts.json`, `web/public/terrain/*.json` | ODbL 1.0 | Map: "Runs and lifts: OpenSkiMap, © OpenStreetMap contributors (ODbL)". Footer: "OpenSkiMap", "OpenSkiData (ODbL)", "© OpenStreetMap contributors". Data files: "Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn" | Map, Footer, About, Data files | Share-alike applies to the derived files (see above). OpenSkiData asks for at most one download per day; we read dumps once and cache. Research 06 §C2, §C6 |
| OpenSkiMap / OpenStreetMap, counted | Resort facts: heights, lifts by kind, marked run length, difficulty and facing | `src/powder_atlas/meta/`; output `web/public/meta/resorts.json` | ODbL 1.0 | "Resort facts are counted from marked runs and lifts on OpenStreetMap, via OpenSkiMap (© OpenStreetMap contributors, ODbL)." | Resort page, "Resort facts and links", Data file | Built with no network from files already in the repo. Marked runs only; says nothing about off-piste ground or what is open. 3 of 36 resorts have fewer than 10 mapped runs and are marked sparse |
| Resort, lift company and tourist office websites | Outbound links: website, lift times, webcams, piste map, snow report | `registry/links.json`, `web/public/meta/resorts.json` | Link only, nothing copied | Link text | Resort page | Hand-collected; each of 131 links fetched once on 2026-12-23 by status only (129 answered, 2 refused the check with HTTP 403). Page content and site terms were not reviewed |
| OpenStreetMap contributors | Same data, via OpenSkiMap and the basemap | as above | ODbL 1.0 | "© OpenStreetMap contributors" (link to openstreetmap.org/copyright) | Footer, Map, About | Research 06 §C6 |
| Wikidata (`wikidata.org/w/api.php`) | Names (ja/fr), coordinates and elevation hints when building the registry | `src/powder_atlas/registry/sources.py`, `registry/build.py` | CC0 1.0 | None required. The registry build records "Wikidata (CC0 1.0)" among its sources | Data files (registry metadata) | Build-time only, at least 5 s between requests. Research 06 (Wikidata note) |
| Mapterhorn terrain tiles (`tiles.mapterhorn.com`) | 3D terrain in the browser; also the source of the committed slope-angle PNGs in `web/public/terrain/slope/` | `web/src/config/sources.ts`, `src/powder_atlas/terrain/slope.py` | Mosaic of national elevation models, each with its own licence. Verified from `attribution.json`: Japan GSI (国土地理院 terms), France IGN (Licence Ouverte 2.0), Switzerland swisstopo OGD, Austria BEV (CC BY 4.0), Copernicus GLO-30 as global fallback, others | "Terrain: © Mapterhorn" (link to mapterhorn.com/attribution); footer "Mapterhorn" | Map, Footer, About; slope README | Mapterhorn "does not require but asks" for credit; the per-source credits are on its attribution page. No rate limit stated, hot-linking not addressed, no SLA. Which source covers which resort is not confirmed per resort. Research 06 §A2 |
| Zone rasters (`web/public/terrain/zones/`), derived from the same elevation tiles as the slope overlay | Colours the 3D terrain by cell score | `src/powder_atlas/terrain/zones.py` | Same as the Mapterhorn and AWS rows: the same tiles, so the same credits and the same unconfirmed items | Same credits as the slope overlay | Map, Footer, About | Not a separate source |
| AWS Terrain Tiles (`elevation-tiles-prod`, Mapzen / Tilezen), automatic fallback | 3D terrain if Mapterhorn fails; fallback for slope PNGs (none used it) | `web/src/config/sources.ts`, `web/src/lib/demFailover.ts`, `src/powder_atlas/terrain/slope.py` | Per-source licences, no single licence text. Per the Tilezen attribution page: SRTM, EU-DEM (Copernicus), Austria DGM, GMTED2010, ETOPO1 and others. Japan is SRTM 30 m | "Terrain: Mapzen / AWS Terrain Tiles (SRTM, GMTED, ETOPO1 and others)" (link to registry.opendata.aws/terrain-tiles/). The upstream credit text is at github.com/tilezen/joerd/blob/master/docs/attribution.md | Map (when active), Footer, About | The EU-DEM credit ("Produced using Copernicus data and information funded by the European Union - EU-DEM layers.") is not in our shown string; see unconfirmed items. Research 06 §A1 |
| OpenFreeMap basemap (`tiles.openfreemap.org`, styles positron and dark) with OpenMapTiles schema | Background map | `web/src/config/sources.ts`, `web/src/map/` | Map data ODbL (OSM); OpenMapTiles schema and design credit as OpenFreeMap states | "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" (links to openfreemap.org, openmaptiles.org, openstreetmap.org/copyright) | Map (style supplies it), Footer, About | Free, no key, no SLA, may stop at any time. Bulk harvesting is not allowed. We load tiles as an ordinary map only. Research 06 §B |

### Trip logistics

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| OurAirports (`airports.csv`, ourairports.com/data) | Gateway and departure-city airport names, coordinates and country for the trip planner (76 departure cities) | `src/powder_atlas/logistics/airports.py`, `logistics/origins.py`; outputs `web/public/logistics/transfers.json`, `origins.json` | Public domain (the site states it; recalled from the data page, not re-read) | "Airport data: OurAirports (public domain)" | Trip planner page, Data files | Streamed once, only needed rows kept. It has no time zone field; zones are set by hand (per country for gateways, per city for departures). Departure-city flight times are our own estimates from these coordinates, not OurAirports data |
| English Wikipedia airport articles ("Airlines and destinations" tables) | Which nonstop routes and airlines are listed to our gateways, and which flights inside Japan are listed from Tokyo and New Chitose | `registry/routes.json`, `src/powder_atlas/logistics/routes.py`; output `web/public/logistics/routes.json` | CC BY-SA 4.0; both files are shared under it | "Route list adapted from Wikipedia airport articles, CC BY-SA 4.0." with links to the source pages | Trip planner page ("Where the route list comes from"), About, Data file | Read 2026-12-23 and processed (charters, cargo and some legs left out, summer-only rows removed). The flights inside Japan were read by hand the same day; their return direction is assumed. Not audited against timetables |
| AeroRoutes, Mainly Miles, Air New Zealand (Japan site), Air Journal | Single published flight times (AeroRoutes, Mainly Miles, Air New Zealand) and winter-season checks (Air Journal) | `registry/routes.json` (`block_min`, `block_source`, `sources`); times also in `web/public/logistics/origins.json` | No reuse licence found. Individual facts only, no text copied | Source links | Trip planner, "Where the route list comes from" | Their terms were not read (unconfirmed). 20 recorded times. A further 149 AeroRoutes flight times were used to fit the flight-time formula; only the fitted constants are in the repo |
| FOSSGIS OSRM routing (`routing.openstreetmap.de`) over OpenStreetMap data | Free-flow car minutes and km from each gateway to each resort | `src/powder_atlas/logistics/routing.py`; `registry/gateways.json` | Map data ODbL 1.0. Server usage policy of the FOSSGIS service (light, non-commercial use; we send about 220 requests in total, one at a time at least 1.5 s apart, cached). The policy text was not re-read for this record | "© OpenStreetMap contributors (ODbL)" and "Routing: Project OSRM via FOSSGIS (routing.openstreetmap.de)", with a "fix the map" link to openstreetmap.org/fixthemap | Trip planner page, Data files | Never called from the browser. Times ignore traffic, winter conditions and passes closed in winter; 57 rows carry a `check` note |
| Wikidata | Coordinates of the four Honshu rail stations used as road-leg origins | `src/powder_atlas/logistics/` | CC0 1.0 | None required | Data files | One lookup each |

### Avalanche context

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| Météo-France BRA bulletins via data.gouv.fr (`files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/...`) | Official danger ratings for French massifs, shown unchanged with issue and validity times | `src/powder_atlas/avalanche/bra.py`, `export.py`; output `web/public/data/avalanche/` | Licence Ouverte 2.0 (Etalab), API field `lov2` | Licence line: "Licence: Licence Ouverte 2.0." Attribution: "Source: Météo-France — Bulletin d'estimation du risque d'avalanche". Issue time is shown in the bulletin box next to it | Avalanche panel, Data files | The licence asks for the producer and the date of the last update; we show the issue time of the bulletin. No rate limit stated; we read about 36 files of about 14 KB per refresh. Data run about 2 days behind. Context only, never advice. Research 05 §A.4 |
| Météo-France massif polygons (`liste-massifs-2026.geojson` on data.gouv.fr) | Point-in-polygon match of resorts to massifs | `src/powder_atlas/avalanche/massifs.py`; `registry/avalanche_regions.json` | Licence Ouverte 2.0 | Same Météo-France line as above | Avalanche panel (region name), Data files | The polygon file's own licence field was taken from the BRA dataset note, not read separately. Research 05 §A.4, §D row 3 |
| Japan Avalanche Network (`data.nadare.jp`) | Link to the official area page only. No data fetched or copied | `src/powder_atlas/avalanche/regions.py` (link constants) | All rights reserved | Link text only | Avalanche panel | Deep links only. Research 05 §A.7 |
| Utah Avalanche Center (`utahavalanchecenter.org`) | Link to the Salt Lake forecast only. No data fetched or copied | `src/powder_atlas/avalanche/regions.py` (link constant) | Not assessed (no data reused) | Link text only | Avalanche panel | Link only |

### Offline evaluation and training data (not shipped as data)

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| SLF / EnviDat "Dataset on new snow water equivalent", doi 10.16904/envidat.590 | Ground truth for new-snow density: the density dataset and the density model evaluation (3,883 Swiss events) | `src/powder_atlas/ml/labels_slf.py` | CC BY 4.0 (verified through the EnviDat API) | Citation the dataset asks for: Magnusson J., Cluzet B., Queno L., Mott R., Oberrauch M., Mazzotti G., Marty C., Jonas T. (2025), Evaluating methods to estimate the water equivalent of new snow from daily snow depth recordings, Cold Regions Science and Technology, https://doi.org/10.1016/j.coldregions.2025.104435; data: SLF, EnviDat, CC BY 4.0. Not shown in the app today | None yet | The dataset is not redistributed and no model trained on it is used. Cite it wherever results are published (the evaluation notes do). Research 02 §B7 |
| NRCS SNOTEL, AWDB REST API (`wcc.sc.egov.usda.gov/awdbRestApi`) | Secondary density labels for Utah (density dataset) and temperature, snow and precipitation checks for Snowbird and Alta (first observation check) | `src/powder_atlas/ml/labels_snotel.py`, `src/powder_atlas/evaluation/snotel.py` | US federal government data, treated as public domain; NRCS terms not read | Credit to give: "Source: USDA NRCS National Water and Climate Center". Not shown in the app today | None yet | Not redistributed. Research 02 §B1 |
| JMA AMeDAS, bosai JSON (`jma.go.jp/bosai/amedas`) | Station temperature, snow depth and precipitation at three Japanese stations, for the first observation check | `src/powder_atlas/evaluation/japan.py` | Japan Meteorological Agency, Public Data License 1.0 (as stated in the check note; the licence page was not re-read for this record) | Credit to give: "Source: Japan Meteorological Agency" (出典：気象庁ホームページ), with a note that the numbers are processed by us. Not shown in the app today | None yet | Not redistributed. Only about 9 days are kept by JMA, so values are cached on first read |
| Météo-France BRA bulletins (see Avalanche context) | Snow and freezing-level numbers for seven massifs, in the first observation check | `src/powder_atlas/evaluation/bra_obs.py` | Licence Ouverte 2.0 | "Source: Météo-France, BRA bulletins" | None (evaluation note only) | Same licence as the avalanche rows |

## If you fork or redeploy this

- **Keep the attributions.** Do not remove the footer, the about page credits, the map attribution
  control or the `attribution` fields in the data files. They are part of the licences.
- **Open-Meteo's free tier is for non-commercial use.** No ads, subscriptions, paid tiers or
  promotion on a site that uses it. A commercial fork needs an Open-Meteo API key and plan.
  Respect the rate limits. This repository runs the pipeline four times a day on shared
  GitHub-hosted runners, about 3,000 weighted calls a day of the free 10,000. Open-Meteo
  sometimes refuses shared addresses; if that keeps happening, run it from your own machine
  or runner.
- **ODbL share-alike.** If you change or extend `registry/resorts.json` or `web/public/terrain/*.json`
  and publish them, publish under the ODbL and keep the OpenSkiData / OpenStreetMap notice.
- **Basemap and terrain servers are free public services** with no guarantee. For heavy traffic,
  host your own tiles (Mapterhorn publishes PMTiles; OpenFreeMap can be self-hosted).
- **Avalanche information is context only.** Keep the disclaimer and the link to the official
  bulletin, show issue and validity times, and keep Météo-France's licence and source line.
- Add the credit for any new source to this file and to `web/src/config/sources.ts` before using it.

## Sources we deliberately do not use

- **Anything that needs a key or account** (Météo-France public API, Mapbox, MapTiles, Stadia and
  similar): no secrets in this project.
- **avalanche.report / EAWS aggregate bulletins** (`static.avalanche.report`): no licence found
  for the aggregate. Per-provider terms apply, so we read only sources whose licence we have
  checked.
- **Avalanche Canada and avalanche.org (US):** endpoints work but no reuse licence; Avalanche
  Canada's terms forbid copying without written consent.
- **Japan Avalanche Network data:** all rights reserved; we link, never fetch or copy.
- **Scraping** (including the token workaround some parsers use for Météo-France's website, and
  bulk-harvesting of tiles): not done; it would breach terms or the spirit of the open-data route.
- **EAWS danger icons and pictograms:** licence not stated; we draw our own numeral and colour chips.
- **OpenTopoMap:** CC BY-SA and asks for light use; not used as a basemap.

## Unconfirmed items

These are not settled. Do not treat the table as final for them.

1. **Mapterhorn upstream credits per resort.** We know the national sources it mixes (GSI, IGN,
   swisstopo, BEV, Copernicus) but have not confirmed which source covers each resort, nor the exact
   wording each requires. Only "© Mapterhorn" with its link is shown. Hot-linking is unaddressed in
   its FAQ. To be confirmed.
2. **Open-Meteo upstream licences for JMA and Météo-France** ("own licence pages", not read).
   Whether the Open-Meteo CC BY credit is enough for them is to be confirmed. Exact wording at
   open-meteo.com/en/licence should be re-read before a public launch.
3. **Whether affiliate or booking links** would breach Open-Meteo's non-commercial terms (not
   mentioned in the terms; ask Open-Meteo before adding any).
4. **AWS Terrain Tiles per-source credits.** The EU-DEM / Copernicus and other upstream credit
   texts are not shown in our attribution string; the SRTM and GMTED credit wording is unverified.
5. **OpenFreeMap / OpenMapTiles credit wording.** Taken from the TileJSON; the OpenFreeMap terms say
   nothing explicit on hot-linking. VersaTiles (manual fallback only) terms were not read.
6. **Licence Ouverte 2.0 obligations** are recorded from general knowledge ("producer and date of
   last update"); the licence text was not re-read in the research note. The massif polygon file's
   own licence was not checked separately.
7. **OpenSkiData processor code licence** is unstated (no SPDX); we use the data files only and
   vendor no code from it. The data licence (ODbL) should be re-checked against the dump's
   `metadata.json`.
8. **Copernicus DEM** (Open-Meteo Elevation API, GLO-30 fallback in Mapterhorn): the Copernicus
   licence and its credit wording were not recorded.
9. **NRCS SNOTEL terms** were not read; "public domain, cite NRCS" is an assumption. SLF IMIS
   terms are unconfirmed (IMIS is not used). The JMA Public Data License 1.0 wording and the
   credit it asks for were taken from the check note, not read from JMA's page.
10. **Utah Avalanche Center and Japan Avalanche Network:** we link only. If data is ever reused,
    permission is needed first.
11. **Evaluation credits in the app.** SLF, SNOTEL and JMA credits are not shown anywhere in the
    app. No trained model ships, so nothing in the app depends on them today. If one ever does,
    add them to the About page first.
12. **The ODbL reading above** (which files are Derivative Databases, that forecast files carry
    the credit and are treated as containing the OpenSkiMap record, and that slope PNGs,
    avalanche files and ensemble files stay outside the share-alike scope) has had no legal
    review.
13. **FOSSGIS OSRM usage policy.** We route about 220 times, once, within what we recall as light
    non-commercial use. The policy page was not re-read for this record. Re-read it before a
    public launch; a self-hosted router is the alternative.
14. **OurAirports "public domain"** is recalled from its data page; confirm the exact wording.
15. **ECMWF open data terms for the ensemble.** Taken from Open-Meteo's licence page (CC BY 4.0);
    ECMWF's own terms and credit wording were not read.
16. **Trip planner links.** Google Flights and Skyscanner searches carry the airports and dates, with no
    affiliate or tracking parameters (see item 3). Neither link format is documented by its site. Their
    terms were read for linking only, by text search, not a legal read: Google's Flights-specific terms were
    not read at all. Kayak, Momondo and Trip.com are not linked because their terms forbid deep links.
17. **Share-alike for the route files.** Releasing `registry/routes.json` and `routes.json` under CC BY-SA 4.0,
    separate from the ODbL files, has had no legal review. The recorded times and `check` flags in the same
    files come from other sources.
18. **Schedule news pages.** AeroRoutes, Mainly Miles, Air New Zealand and Air Journal: no reuse licence was
    found and their terms were not read. We take single facts and link.
19. **Official resort links.** The sites' terms on linking were not read.
