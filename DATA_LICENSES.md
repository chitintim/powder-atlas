# Data licences and attribution

Checked 2026-11-30 against the code in `src/` and `web/src/` and the research notes in
`docs/research/`. This is a record of what we use and what each provider asks for. It is not
legal advice. Items we could not confirm are listed at the end; they are not settled.

## Code licence and data licences

- **Code:** MIT (see `LICENSE`). It covers the Python pipeline, the web app and the docs.
- **Data:** not covered by the MIT licence. Every source below keeps its own licence.
  The generated files in `web/public/data/` (forecasts, scores, avalanche context) are built
  from Open-Meteo, Météo-France and our own model; they carry the attribution strings shown in
  the table. `registry/resorts.json` and `web/public/terrain/*.json` are derived from
  OpenStreetMap data and are offered under the ODbL (see the next section).

### What ODbL share-alike means for our files

OpenSkiMap and OpenStreetMap data are under the Open Database Licence 1.0. If you publish a
database built from them, you must keep the credit and publish your database under the ODbL too.
We do this for the files that contain OpenSkiMap/OSM content:

- `registry/resorts.json` (ski-area names, outlines, lift and run counts, elevations)
- `web/public/terrain/*.json` (runs and lifts for the 3D view)

**We offer these files under ODbL 1.0.** If you copy or extend them, keep the notice
("Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org,
Who's On First, © Mapterhorn") and share your version under the ODbL. The app code and the
rendered map are not covered by share-alike; they only need the credit. Forecast files embed
the resort record taken from OpenSkiMap, so they carry the ODbL credit in their `attribution`.
Slope PNGs and avalanche files are built from other sources and are kept in separate files so
that the ODbL scope stays clear. This is the standard reading (research 06 §C6) and has not had a legal review.

## Sources used today

Column "Shown where": **Footer** = page footer on every page (`web/src/app.ts`); **About** = the
about/provenance page (`web/src/views/provenance.ts`); **Map** = the map attribution control;
**Avalanche panel** = `web/src/views/avalancheSection.ts`; **Data files** = the `attribution`
field in the JSON files.

### Weather and elevation

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| Open-Meteo forecast API (`api.open-meteo.com/v1/forecast`) and the national model data it serves: JMA (`jma_msm`), Météo-France (`meteofrance_arome_france`), ECMWF (`ecmwf_ifs025`), NOAA (`gfs_global`, `gfs_hrrr`) | Hourly forecasts for every resort, blended into our own snow model | `src/powder_atlas/fetch/` (`openmeteo.py`, `plan.py`, `blend.py`), `src/powder_atlas/export/build.py` | CC BY 4.0. The underlying services have their own licences listed at open-meteo.com/en/licence: ECMWF and NOAA are listed as CC BY / open; JMA and Météo-France have their own licence pages (not read) | "Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com" and "Forecast values are modified and combined by powder-atlas; scores and indices derived from model data of {the providers actually used} via Open-Meteo." Footer label: "Weather data by Open-Meteo.com" (link to open-meteo.com) followed by "(CC BY 4.0)" | Footer, About, Data files (`attribution` in each resort file and `index.json`) | **Free tier is non-commercial only** (no ads, subscriptions or paid tier). Limits 600/min, 5,000/h, 10,000/day, 300,000/month, by IP; shared CI hosts may be limited earlier; no uptime guarantee; no key. Cost per call is variables x models x locations / 10. Checked 2026-11-30. Research 01 §1.1 to §1.4 |
| Open-Meteo Historical / Historical Forecast APIs | Offline only: ML training and evaluation, not used by the site build | `src/powder_atlas/ml/fetch_openmeteo.py` | CC BY 4.0, same pool and limits | none shown (no output of these calls is published) | none | Spread long pulls over several days. Research 01 §6 |
| Open-Meteo Elevation API (Copernicus DEM GLO-90) | Sanity check of resort point elevation when building the registry | `src/powder_atlas/registry/` (see `registry/README.md`, step 3) | CC BY 4.0 (Open-Meteo); the DEM is Copernicus | Covered by the Open-Meteo line above and the Copernicus line in the unconfirmed list | About (Open-Meteo credit) | 1 call per coordinate. Research 01 §7 |

### Map, terrain and pistes

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| OpenSkiMap / OpenSkiData (`tiles.openskimap.org/geojson/*.geojson`), built from OpenStreetMap | Ski-area outlines and elevations (registry); runs and lifts (3D view) | `src/powder_atlas/registry/sources.py`, `src/powder_atlas/terrain/openskimap.py`; outputs `registry/resorts.json`, `web/public/terrain/*.json` | ODbL 1.0 | Map: "Runs and lifts: OpenSkiMap, © OpenStreetMap contributors (ODbL)". Footer: "OpenSkiMap", "OpenSkiData (ODbL)", "© OpenStreetMap contributors". Data files: "Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn" | Map, Footer, About, Data files | Share-alike applies to the derived files (see above). OpenSkiData asks for at most one download per day; we read dumps once and cache. Research 06 §C2, §C6 |
| OpenStreetMap contributors | Same data, via OpenSkiMap and the basemap | as above | ODbL 1.0 | "© OpenStreetMap contributors" (link to openstreetmap.org/copyright) | Footer, Map, About | Research 06 §C6 |
| Wikidata (`wikidata.org/w/api.php`) | Names (ja/fr), coordinates and elevation hints when building the registry | `src/powder_atlas/registry/sources.py`, `registry/build.py` | CC0 1.0 | None required. The registry build records "Wikidata (CC0 1.0)" among its sources | Data files (registry metadata) | Build-time only, at least 5 s between requests. Research 06 (Wikidata note) |
| Mapterhorn terrain tiles (`tiles.mapterhorn.com`) | 3D terrain in the browser; also the source of the committed slope-angle PNGs in `web/public/terrain/slope/` | `web/src/config/sources.ts`, `src/powder_atlas/terrain/slope.py` | Mosaic of national elevation models, each with its own licence. Verified from `attribution.json`: Japan GSI (国土地理院 terms), France IGN (Licence Ouverte 2.0), Switzerland swisstopo OGD, Austria BEV (CC BY 4.0), Copernicus GLO-30 as global fallback, others | "Terrain: © Mapterhorn" (link to mapterhorn.com/attribution); footer "Mapterhorn" | Map, Footer, About; slope README | Mapterhorn "does not require but asks" for credit; the per-source credits are on its attribution page. No rate limit stated, hot-linking not addressed, no SLA. Which source covers which resort is not confirmed per resort. Research 06 §A2 |
| AWS Terrain Tiles (`elevation-tiles-prod`, Mapzen / Tilezen), automatic fallback | 3D terrain if Mapterhorn fails; fallback for slope PNGs (none used it) | `web/src/config/sources.ts`, `web/src/lib/demFailover.ts`, `src/powder_atlas/terrain/slope.py` | Per-source licences, no single licence text. Per the Tilezen attribution page: SRTM, EU-DEM (Copernicus), Austria DGM, GMTED2010, ETOPO1 and others. Japan is SRTM 30 m | "Terrain: Mapzen / AWS Terrain Tiles (SRTM, GMTED, ETOPO1 and others)" (link to registry.opendata.aws/terrain-tiles/). The upstream credit text is at github.com/tilezen/joerd/blob/master/docs/attribution.md | Map (when active), Footer, About | The EU-DEM credit ("Produced using Copernicus data and information funded by the European Union - EU-DEM layers.") is not in our shown string; see unconfirmed items. Research 06 §A1 |
| OpenFreeMap basemap (`tiles.openfreemap.org`, styles positron and dark) with OpenMapTiles schema | Background map | `web/src/config/sources.ts`, `web/src/map/` | Map data ODbL (OSM); OpenMapTiles schema and design credit as OpenFreeMap states | "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" (links to openfreemap.org, openmaptiles.org, openstreetmap.org/copyright) | Map (style supplies it), Footer, About | Free, no key, no SLA, may stop at any time. Bulk harvesting is not allowed. We load tiles as an ordinary map only. Research 06 §B |

### Avalanche context

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| Météo-France BRA bulletins via data.gouv.fr (`files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/...`) | Official danger ratings for French massifs, shown unchanged with issue and validity times | `src/powder_atlas/avalanche/bra.py`, `export.py`; output `web/public/data/avalanche/` | Licence Ouverte 2.0 (Etalab), API field `lov2` | Licence line: "Licence: Licence Ouverte 2.0." Attribution: "Source: Météo-France — Bulletin d'estimation du risque d'avalanche". Issue time is shown in the bulletin box next to it | Avalanche panel, Data files | The licence asks for the producer and the date of the last update; we show the issue time of the bulletin. No rate limit stated; we read about 36 files of about 14 KB per refresh. Data run about 2 days behind. Context only, never advice. Research 05 §A.4 |
| Météo-France massif polygons (`liste-massifs-2026.geojson` on data.gouv.fr) | Point-in-polygon match of resorts to massifs | `src/powder_atlas/avalanche/massifs.py`; `registry/avalanche_regions.json` | Licence Ouverte 2.0 | Same Météo-France line as above | Avalanche panel (region name), Data files | The polygon file's own licence field was taken from the BRA dataset note, not read separately. Research 05 §A.4, §D row 3 |
| Japan Avalanche Network (`data.nadare.jp`) | Link to the official area page only. No data fetched or copied | `src/powder_atlas/avalanche/regions.py` (link constants) | All rights reserved | Link text only | Avalanche panel | Deep links only. Research 05 §A.7 |
| Utah Avalanche Center (`utahavalanchecenter.org`) | Link to the Salt Lake forecast only. No data fetched or copied | `src/powder_atlas/avalanche/regions.py` (link constant) | Not assessed (no data reused) | Link text only | Avalanche panel | Link only |

### Offline training data (ML, not shipped as data)

| Source | What we use it for | Where in the repo | Licence | Attribution we show (exact string) | Shown where | Notes and terms |
|---|---|---|---|---|---|---|
| SLF / EnviDat "Dataset on new snow water equivalent", doi 10.16904/envidat.590 | Ground truth for new-snow density in model training and evaluation | `src/powder_atlas/ml/labels_slf.py` | CC BY 4.0 (verified through the EnviDat API) | Citation to give: Magnusson et al. (2025), Cold Regions Science and Technology, doi 10.1016/j.coldregions.2025.104435, with the dataset DOI above. Not shown in the app today | None yet | The dataset is not redistributed. Cite it wherever training results or a trained model are published. Research 02 §B7 |
| NRCS SNOTEL, AWDB REST API (`wcc.sc.egov.usda.gov/awdbRestApi`) | Secondary snow-density labels for Utah | `src/powder_atlas/ml/labels_snotel.py` | US federal government data, treated as public domain; NRCS terms not read | Credit to give: "USDA NRCS National Water and Climate Center". Not shown in the app today | None yet | Not redistributed. Research 02 §B1 |

## If you fork or redeploy this

- **Keep the attributions.** Do not remove the footer, the about page credits, the map attribution
  control or the `attribution` fields in the data files. They are part of the licences.
- **Open-Meteo's free tier is for non-commercial use.** No ads, subscriptions, paid tiers or
  promotion on a site that uses it. A commercial fork needs an Open-Meteo API key and plan.
  Respect the rate limits; run the pipeline from your own machine or runner, not on a schedule
  from shared IPs.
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
   terms are unconfirmed (IMIS is not used).
10. **Utah Avalanche Center and Japan Avalanche Network:** we link only. If data is ever reused,
    permission is needed first.
11. **ML attribution in the app.** SLF and SNOTEL credits are not shown anywhere yet. If a trained
    model ships behind a flag, add them to the About page.
12. **The ODbL reading above** (which files are Derivative Databases, and that slope PNGs and
    forecasts stay outside the share-alike scope) has had no legal review.
