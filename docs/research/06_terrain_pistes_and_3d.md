# 06 - Terrain, pistes, basemaps and 3D (research)

Research date: 2026-11-30 (all "accessed" dates below are 2026-11-30).
Tags: **VERIFIED** = official page or a live call made today; `[unverified]` = from memory or secondary source, re-check before relying on it.
Test calls used UA `powder-atlas/0.1 (open-source research)` and `Origin: https://example.org` for CORS checks. Full list in section "Tested-calls table".

---------------------------------------------------------------------

## Summary and recommendations

1. **Browser DEM: Mapterhorn** (`https://tiles.mapterhorn.com/{z}/{x}/{y}.webp`, terrarium encoding, 512 px, CORS `*`, no key, no rate limit stated). VERIFIED live. It is a mosaic of national DEMs and is the only keyless browser source that gives real high resolution for BOTH our regions: Japan = GSI DEM 1/5/10 m, French Alps = IGN RGE ALTI 1 m/5 m + LiDAR HD 0.5 m, Austria 1 m, swissALTI3D 0.5 m, Italy regional LiDAR (source catalogue `https://download.mapterhorn.com/attribution.json`, VERIFIED).
2. Mapterhorn max zoom is **not uniform**: Kiroro and Hakuba 404 at z17 (z16 OK); Val d'Isere z17 OK, z18 404. Set the raster-dem `maxzoom` per region (Japan 16, Alps 17) so MapLibre overzooms instead of requesting 404s.
3. **Fallbacks for the DEM**: (a) AWS Terrain Tiles terrarium PNG (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, z0-15, CORS `*`) - but in Japan this is only **SRTM 30 m** (tile response header `x-amz-meta-x-imagery-sources: srtm/..., gmted/..., etopo1/...`), the joerd attribution list has no Japanese source; (b) GSI `dem_png` (z14 max, 10 m) and `dem5a_png` (z15, 5 m, **patchy coverage**: 200 at Hakuba, 404 at Niseko and Kiroro tiles tested) via MapLibre `encoding: "custom"`.
4. **Pistes/lifts/ski-area outlines: use OpenSkiData (OpenSkiMap) GeoJSON** as the primary source (`https://tiles.openskimap.org/geojson/{ski_areas,runs,lifts}.geojson`, CORS `*`, ODbL). It already has per-run **elevation profile**, difficulty, grooming, gladed, patrolled, uses (incl. `skitour`), ski-area membership, ski-area polygons and per-area stats. It does NOT have slope angle/aspect per run (we compute). Files are huge (runs 852 MB, lifts 120 MB, ski_areas 21 MB): the pipeline must stream-filter by ski-area id, not commit them. Max one download per day (their rule).
5. **Overpass only as a supplement** (e.g. for tags OpenSkiData drops, such as `piste:type=skitour` outside areas, `landuse=winter_sports` polygons, `piste:ref`). A handful of small queries worked on overpass-api.de (one 502 "at capacity" then OK on retry).
6. **Basemap primary: OpenFreeMap** (`https://tiles.openfreemap.org/styles/liberty`, also `positron`, `bright`; free, no key, CORS `*`, vector, OpenMapTiles schema, z0-14, no SLA). **Fallback: VersaTiles** (`https://tiles.versatiles.org/assets/styles/colorful/style.json`, CORS `*`, VERIFIED) and, for Japan, **GSI std raster tiles** (`https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png`, CORS `*`). Self-hosted Protomaps PMTiles is the "no third party at all" option, but a regional extract is not tiny (planet = 140 GB today) - see B.
7. **MapLibre GL JS is v6.20.0 (2026-11-27)** (v5.24.1 still receiving backports). v6 is ESM-only and WebGL2-only. Native: `raster-dem` + `setTerrain`, `hillshade` with 5 methods incl. `multidirectional` (since 5.5.0), `color-relief` hypsometric layer (since 5.6.0), `encoding: custom` (since 3.4.0), globe, sky/fog. **No native slope-angle or aspect layer** (layer type enum has none).
8. **Slope/aspect shading v0 (tonight)**: client-side, no Python needed. Use `color-relief` is elevation-only, so for slope use the cheap trick: **precompute per-resort slope+aspect PNG (RGBA) overlay in Python** from the same DEM and drape it as an `image`/`raster` source on terrain (approach 1). It is deterministic, small (about 100-400 KB per resort) and works on phones. Approach 2 (a `addProtocol` tile source computing slope from DEM tiles in a canvas/WebGL, `maplibre-contour` style) is the "later" path for continuous zoom-dependent detail.
9. **Sun/shade v0**: `suncalc` (BSD-2, v2.1.4) -> set `hillshade-illumination-direction` / `-altitude` (+ `hillshade-method: multidirectional` or `igor`) from sun azimuth/altitude. This is shading, not cast shadows. **Later**: Python-precomputed horizon/shadow masks per resort for 3-5 times of day (numpy ray march on the 5-10 m DEM). ShadeMap's simulator needs an API key (README: `apiKey` from shademap.app) and is `UNLICENSED` on npm: EXCLUDED.
10. **Python terrain stats**: `rasterio` windowed read of Copernicus GLO-30 COG over HTTPS with no credentials works (0.3-0.6 s for a resort window, VERIFIED); numpy Horn slope/aspect; ESA WorldCover 10 m COG on S3 also anonymous (VERIFIED) for tree-cover class 10. But for Japan GLO-30 is only 30 m; prefer **Mapterhorn tiles fetched by the pipeline** (same data the browser sees, 1-10 m in Japan and France) - decode terrarium in numpy, zero GDAL dependency.
11. **Licence traps**: OpenSkiData and OSM derived JSON = ODbL (attribution + share-alike on the derived DATABASE; our public repo satisfies it if we publish the derived JSON under ODbL). GSI tiles: attribution "国土地理院" required; real-time web loading needs no 測量法 application. OpenTopoMap is CC-BY-SA and "no heavy use" - not a primary basemap. Stadia/MapTiler/Mapbox excluded (keys).
12. **Surprises**: (i) AWS terrain tiles = SRTM 30 m in Japan, so Mapterhorn is a big upgrade; (ii) GSI `dem5a_png` has holes (Niseko/Kiroro 404); (iii) Kiroro in OSM is decently mapped (67 downhill ways, 100% difficulty) but only 34/67 are named, 0 `gladed` tags anywhere in Kiroro or Val d'Isere samples, and Japan uses `piste:grooming=backcountry` heavily for ungroomed (powder-relevant) runs; (iv) `kumi.systems` Overpass is no longer in the OSM wiki public list; (v) the OpenSkiMap vector tile layer `https://tiles.openskimap.org/openskimap.json` also exists (z0-15, layers runs/lifts/skiareas/spots) - usable directly in MapLibre as a zero-cost v0 data source.

---------------------------------------------------------------------

## A. Elevation data usable in a browser with no key

### A1. AWS Terrain Tiles (Mapzen/Tilezen "joerd")

- URL template: `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` (also `https://elevation-tiles-prod.s3.amazonaws.com/...`). Other prefixes in the bucket: `normal/`, `geotiff/`, `skadi/` (SRTM-style HGT, 1x1 deg) - the prefix list is from the registry/joerd docs `[unverified for geotiff/skadi paths]`.
- VERIFIED live: HTTP 200 `image/png`; **GET** returns `Access-Control-Allow-Origin: *`, `Access-Control-Expose-Headers: x-amz-meta-x-imagery-sources` (a HEAD with Origin shows no CORS header - test with GET). 256 px tiles. z15 returns 200, z16 returns 404, so **max zoom 15** (about 4.8 m/px at equator, but the data are far coarser).
- Per-tile provenance header, VERIFIED: a Tokyo-area z10 tile reports `x-amz-meta-x-imagery-sources: srtm/N35E139.tif, gmted/..., etopo1/...` => **Japan = SRTM 30 m**.
- Underlying sources and attribution texts (Tilezen joerd attribution page, `https://github.com/tilezen/joerd/blob/master/docs/attribution.md`, VERIFIED): SRTM 30 m global; EU-DEM (Europe; "Produced using Copernicus data and information funded by the European Union - EU-DEM layers."); Austria DGM ("© offene Daten Österreichs - Digitales Geländemodell (DGM) Österreich."); GMTED2010; ETOPO1; USGS 3DEP; Canada CDEM; Norway Kartverket 10 m; UK EA 2 m; Australia 5 m; NZ 8 m; ArcticDEM; Mexico INEGI. The page lists **no Japanese or French/Swiss national source**. In the Alps the effective data is EU-DEM 25 m / SRTM / Austria DGM (that page does not state resolution for each) .
- Registry page `https://registry.opendata.aws/terrain-tiles/` (VERIFIED): buckets `elevation-tiles-prod` (us-east-1) and `elevation-tiles-prod-eu` (eu-central-1), `--no-sign-request`, "Managed by Mapzen, a Linux Foundation project", licence = per-source attribution (no single licence text on the registry page).
- MapLibre snippet: `{type:"raster-dem", tiles:[...], encoding:"terrarium", tileSize:256, maxzoom:15}`.
- Verdict: good fallback, **not good enough for slope work in Japan**.

### A2. Mapterhorn (recommended)

- Project: `https://mapterhorn.com`, code BSD-3, repo `https://github.com/mapterhorn/mapterhorn` (456 stars, pushed 2026-11-23, VERIFIED via GitHub API). "Public terrain tiles for interactive web map visualizations."
- TileJSON, VERIFIED: `https://tiles.mapterhorn.com/tilejson.json` -> `tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"]`, `encoding: "terrarium"`, `tileSize: 512`, bounds world, attribution `<a href='https://mapterhorn.com/attribution'>© Mapterhorn</a>`. (Content-type of the tilejson is `text/plain`, so give MapLibre the tiles array, not `url`, to avoid sniffing trouble.)
- Tile response, VERIFIED: `image/webp`, 100-150 KB per 512 px tile, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=604800`.
- Migration note from AWS (their README, VERIFIED): swap the URL, keep `encoding: "terrarium"`, set `tileSize: 512`.
- Max zoom varies with source resolution (live tests): Kiroro (43.06N 141.01E) z12-z16 = 200, z17 = 404. Hakuba z16 = 200, z17 = 404. Val d'Isere z14 and z17 = 200, z18 = 404. => treat 16 (Japan) / 17 (Alps) as the cap; MapLibre `maxzoom` on the source makes it overzoom.
- Coverage/sources, VERIFIED from `https://download.mapterhorn.com/attribution.json` (151 entries, 95 KB):
  - Japan: `jpdem1a` 1 m, `jpdem5a/5b/5c` 5 m, `jpdem10a/10b` 10 m; producer 国土交通省国土地理院 (GSI), licence "国土地理院コンテンツ利用規約 / 測量法に基づく国土地理院長承認(使用) R 8JHs ...". (Coverage holes of GSI 1 m/5 m still exist; 10 m is nationwide. Kiroro/Niseko appear to be at 10 m class since z17 is 404 `[inference]`.)
  - France: `frrgealti1metro` 1 m, `frrgealti5metro` 5 m, `frhd*` MNT LiDAR HD 0.5 m (several blocks, not necessarily the Alps yet); licence "Licence Ouverte / Open Licence version 2" (Etalab 2.0 equivalent).
  - Switzerland `swissalti3d` 0.5 m (swisstopo OGD); Austria `at1` 1 m (BEV, CC-BY-4.0) + regional (Salzburg, Kärnten ...); Italy `itaosta`, `itpiemonte`, `itlombardia`, `itbozen`, `ittrentino`, `tinitaly` (10 m); Slovenia `si`, Germany Bavaria `debayern`; global fallback `glo30` (Copernicus 30 m).
  - US 1 m/10 m, Canada, Australia, NZ, Norway, Spain etc. also present (not needed now).
- Attribution rule (FAQ `https://mapterhorn.com/faq`, VERIFIED): many sources require attribution; Mapterhorn itself "does not require but asks". Link `https://mapterhorn.com/attribution` or host `attribution.json` yourself. Commercial and non-commercial use allowed subject to source licences. **No rate limit currently**; for bulk, use PMTiles + `pmtiles extract`. Hot-linking is not addressed on the FAQ `[unverified - ask/implicitly OK; keep traffic modest, add a fallback]`.
- PMTiles: planet archive at `https://download.mapterhorn.com/planet.pmtiles` = **355,579,263,191 bytes (355 GB)**, HEAD 200, VERIFIED. Self-hosting a regional extract (e.g. Hokkaido + Nagano + French Alps at z<=14) via `pmtiles extract --bbox` is possible; size not measured `[unverified; estimate low hundreds of MB]`.
- Risk: young project (2025), no SLA; the free endpoint could change. Mitigation: pipeline pre-extracts resort DEM windows to our own small PNG/WebP (see recommendation) so the browser can fall back to local data.

### A3. Copernicus DEM GLO-30 on AWS Open Data

- Registry `https://registry.opendata.aws/copernicus-dem/` (VERIFIED): bucket `copernicus-dem-30m` (eu-central-1), anonymous (`--no-sign-request`), COG, GLO-30 "Public" (some countries' tiles not public) + GLO-90 in `copernicus-dem-90m`; STAC endpoints exist; licence = "Copernicus licence" (free for the general public; text not on the page); suggested citation: "Copernicus Digital Elevation Model (DEM) was accessed on DATE from https://registry.opendata.aws/copernicus-dem". Standard attribution text from the data provider: "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved." `[unverified, from memory]`.
- VERIFIED live: `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N45_00_E006_00_DEM/Copernicus_DSM_COG_10_N45_00_E006_00_DEM.tif` -> HTTP 200, 42.3 MB, `Accept-Ranges: bytes`, no CORS header (fine for Python; not for browser). The Hokkaido tile `..._N43_00_E140_00_DEM` = 7.9 MB.
- Naming: `Copernicus_DSM_COG_10_{N|S}{lat:02d}_00_{E|W}{lon:03d}_00_DEM/...DEM.tif`, 1x1 degree tiles, float32 metres, 1 arc-sec (about 0.0002778 deg). It is a DSM (surface model: includes forests/buildings) - slightly overstates snow-surface slopes in forest; note in UI. 
- Python (VERIFIED, `uv run --with rasterio --with numpy`): `rasterio.open(url)` + `from_bounds(...)` windowed read of a 0.17x0.12 deg resort window took 0.6 s (Val d'Isere area, 432x432 px) and 0.3 s (Kiroro). No credentials needed (set `AWS_NO_SIGN_REQUEST=YES` if using the `s3://` form; the https form worked without it).
- `rio-tiler` would also work but is overkill for a handful of resort windows.

### A4. National high-res DEMs (direct access)

**IGN France (Géoplateforme)**
- Key-less VERIFIED today: `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetCapabilities` -> 200, CORS `*`; WMTS tile requests for `ORTHOIMAGERY.ORTHOPHOTOS` (image/jpeg) and `GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2` (image/png) returned 200 with no key; WMS `https://data.geopf.fr/wms-r/wms` returned 200 for GetCapabilities and for a `GetMap` of `ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES` as `image/x-bil;bits=32` (100x100 px = 40,000 B of float32 heights), CORS `*`. So **no key needed for open data in 2026** at the moment of testing; IGN publishes quotas for WFS (30 req/s/IP per data.gouv dataservice page, secondary source) and a March 2026 notice about WFS/WMS-V changes `[unverified, snippet truncated]`. Official 2026 policy page not retrieved (geoservices.ign.fr doc URL redirected to cartes.gouv.fr) - treat "no key" as `[verified by test, policy unverified]`.
- Elevation WMTS layers in capabilities (VERIFIED list): `ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW` (hillshade image), `ELEVATION.SLOPES`, `ELEVATION.SLOPES.HIGHRES`, `GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN` (slope map for mountain areas - an **IGN-rendered slope-angle overlay already exists for France**, ready as raster tiles; that tile request was not tested for a 200 - my one SHADOW test at z14 returned 400, probably wrong matrix set/format `[unverified]`), `ELEVATION.CONTOUR.LINE`, `IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW`, `PLANIGN.LIDAR.TERRAIN`. No terrarium/Mapbox RGB-encoded WMTS: the DEM itself is only via WMS/WCS as float rasters or via downloads (RGE ALTI as ASCII grid/GeoTIFF). For MapLibre, use Mapterhorn (which already ingests RGE ALTI 1 m/5 m and LiDAR HD).
- Licence: Licence Ouverte 2.0 (Etalab 2.0), attribution "IGN" (per Mapterhorn catalogue entry: "Licence Ouverte / Open Licence version 2").

**GSI Japan**
- URLs (VERIFIED live, CORS `*`, `image/png`, 256x256, RGB 8-bit): `https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png` (z14 returned 200 at Kiroro and Hakuba; DEM10B-class nationwide), `https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/{z}/{x}/{y}.png` (z15; **200 at Hakuba tile 15/28929/12788, 404 at Niseko 15/29189/12057 and Kiroro 15/29218/12032**). `/xyz/dem/` (text CSV) at Kiroro z14 was 404 (wrong path, not investigated).
- Encoding, VERIFIED on `https://maps.gsi.go.jp/development/demtile.html` (page rendering lost superscripts; formula is the standard one): x = 2^16 R + 2^8 G + B; if x < 2^23, h = x * u; if x = 2^23, h = NA; if x > 2^23, h = (x - 2^24) * u; u = 0.01 m. No-data pixel = (R,G,B) = (128,0,0).
- Use in MapLibre without a protocol hack: `encoding: "custom", redFactor: 655.36, greenFactor: 2.56, blueFactor: 0.01, baseShift: 0` (formula in style spec: elevation = R*redFactor + G*greenFactor + B*blueFactor + baseShift, defaults 1/1/1/0). Caveats: negative heights (below sea level) and the no-data pixel (128,0,0) decode to +83,886 m spikes, so only use over land with coverage, or transcode via `addProtocol` (decode PNG -> terrarium, mapping no-data to the neighbour/0). Recommended only as a fallback, since Mapterhorn already contains GSI data.
- Terms (VERIFIED, `https://maps.gsi.go.jp/development/ichiran.html`): tiles are under the 国土地理院コンテンツ利用規約 (GSI content terms); for 基本測量成果 non-real-time use a 測量法 application may be needed, but for real-time loading in websites/apps "attribution alone is enough"; credit text "国土地理院" or "地理院タイル" with a link to the tile list page (`https://maps.gsi.go.jp/development/ichiran.html`); some tile sets need extra source notes (see the 備考 column). Hot-linking from a public site is therefore the intended use (real-time loading). Pre-processing/redistributing derived data (our Python-extracted JSON/PNG) falls under 国土地理院コンテンツ利用規約 (compatible with CC BY 4.0 per GSI's terms `[unverified]`) - cite "出典: 国土地理院".
- Also on the tile list: slope map 傾斜量図 (z3-15, DEM5A/5B/10B, Japan-wide), hillshade 陰影起伏図 (z2-16), colour relief 色別標高図 (z5-15), red relief 赤色立体地図 (z2-14, DEM10B) - all raster tiles, ready-made, VERIFIED on the list page. `https://cyberjapandata.gsi.go.jp/xyz/slopemap/{z}/{x}/{y}.png` as the slope overlay path is from memory `[unverified, test before use]`; the slope map is a GSI-style classified colour image and uses their own angle classes (not our ski-specific 25/30/35/40 degree bands).

**swisstopo swissALTI3D** - Open Government Data since 2021 (0.5 m / 2 m); in Mapterhorn as `swissalti3d` (0.5 m, VERIFIED in catalogue). Not needed directly. Licence text/attribution for swisstopo OGD: "Source: swisstopo" `[unverified]`.

**Austria DGM** - BEV ALS-DGM 1 m, CC-BY-4.0, in Mapterhorn as `at1` (VERIFIED in catalogue); also in AWS terrain tiles at lower resolution.

### A5. Using non-terrarium encodings in MapLibre (VERIFIED)

Style spec `https://maplibre.org/maplibre-style-spec/sources/` (raster-dem): `encoding` = `mapbox` (default) | `terrarium` | `custom`; for `custom`: `redFactor`, `greenFactor`, `blueFactor` (default 1) and `baseShift` (default 0); custom since GL JS 3.4.0; native SDKs not yet. Also `tileSize` default 512 (so give 256 for GSI/AWS), `maxzoom` default 22 (tiles of this zoom are overzoomed above it), `bounds`, `tiles` tokens `{z}{x}{y}{quadkey}{bbox-epsg-3857}{prefix}{ratio}`. No `scheme` option on raster-dem (TMS not supported - use `{y}` XYZ sources). A changelog fix in v6.12-ish: "color-relief with a custom DEM encoding whose factor is 0 collapsed the ramp (#6411)" - GSI custom factors are non-zero so unaffected, but test color-relief with the custom decode.

---------------------------------------------------------------------

## B. Basemaps with no key

| Option | Verified status | Use |
|---|---|---|
| **OpenFreeMap** | `https://tiles.openfreemap.org/styles/{liberty,positron,bright}` 200, CORS `*`; TileJSON `https://tiles.openfreemap.org/planet` -> versioned tiles `https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf`, maxzoom 14, OpenMapTiles layers (incl. `mountain_peak`, `landcover`, `transportation`, `poi`). Glyphs `https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf`, sprite `https://tiles.openfreemap.org/sprites/ofm_f384/ofm`. ToS (`https://openfreemap.org/tos/`): "completely free", no key, no general rate limit, no SLA, may stop "at any time"; hot-linking not explicitly addressed; automated bulk harvesting prohibited (offline downloads limited to 3,000 tiles/50 MB, 4 parallel, unique UA). | **Primary** |
| **VersaTiles** | `https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}` returns MVT 200 CORS `*`; style `https://tiles.versatiles.org/assets/styles/colorful/style.json` 200 (199 KB) CORS `*`; also `tiles/hillshade-vectors` MVT 200 (a vector hillshade layer exists) and `tiles/elevation` not tested/404 pattern uncertain. Free/open, OSM data (ODbL), schema Shortbread. Usage policy page not read `[unverified]`. | **Fallback** |
| **GSI standard map** | `https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png` 200 CORS `*`; Japanese labels (important for Japan resorts); attribution "地理院タイル". Also `.../xyz/pale/`, `.../xyz/seamlessphoto/` `[unverified paths]`. | Japan raster fallback / label reference |
| **IGN Plan IGN v2 / ortho** | `https://data.geopf.fr/wmts?...LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM&FORMAT=image/png` 200 no key CORS `*`; ortho `ORTHOIMAGERY.ORTHOPHOTOS` jpeg 200. Raster via `{z}/{y}/{x}` -> `TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`. | France raster option; ortho as an optional satellite drape (nice for visual 3D) |
| **OpenTopoMap** | `https://tile.opentopomap.org/{z}/{x}/{y}.png` 200 CORS `*` (HEAD). About page (`https://opentopomap.org/about`, VERIFIED): embedding allowed if server not strained, no availability guarantee, CC-BY-SA, attribution "Kartendaten: © OpenStreetMap-Mitwirkende, SRTM | Kartendarstellung: © OpenTopoMap (CC-BY-SA)". Raster 256 px, contours baked in (bad under hillshade), SRTM-based so weak in Japan. | Not recommended; optional "topo" toggle, low traffic only |
| **Protomaps (self-host)** | Daily planet builds `https://build.protomaps.com/YYYYMMDD.pmtiles` (today's `20261130.pmtiles` = **139,949,517,460 B = 140 GB**, HEAD 200 CORS-less on HEAD), index `https://build-metadata.protomaps.dev/builds.json`. Docs (`https://docs.protomaps.com/basemaps/downloads`, VERIFIED): zooms 0-15; "each additional zoom level roughly doubles the size"; extract with `pmtiles extract`; do not hot-link the downloads; ODbL produced work, OSM attribution; style package `@protomaps/basemaps` 5.7.2 (BSD-3), reader `pmtiles` 4.5.0 (BSD-3). | Optional later: ship a small extract (e.g. z0-13 for resort bboxes) inside the app; size not measured `[unverified; expect tens of MB per resort region at z<=14, need measuring]`. GitHub Pages has a 1 GB site limit and 100 MB/file limit `[unverified]`, so only a sliced extract per resort fits. |
| Stadia, MapTiler, Mapbox, Thunderforest | need API keys | EXCLUDED |

Recommendation: primary OpenFreeMap vector (Liberty, with our own thin style on top: hide its POIs/ landcover that clash with hillshade, keep place labels and peaks), fallback VersaTiles colorful, with a runtime `style` switch on `error` events. A basemap is less critical in 3D mode since the terrain hillshade + piste layers carry the look; the main role is labels (`name:ja`/`name:latin` via OpenMapTiles fields) and roads/villages.

---------------------------------------------------------------------

## C. Pistes, lifts, resort outlines

### C1. OSM tagging (wiki `https://wiki.openstreetmap.org/wiki/Key:piste:type`, VERIFIED; other items from the OSM wiki Piste Maps pages `[unverified]`)
- `piste:type` = `downhill`, `nordic`, `skitour`, `hike`, `sled`, `sleigh`, `ice_skate`, `snow_park`, `playground`, `ski_jump`, `fatbike`, `snowkite`, `snowmobile`, plus `connection` (seen in live data) - note `snowshoe`/`hiking` are documented as mistakes.
- `piste:difficulty` (`novice`, `easy`, `intermediate`, `advanced`, `expert`, `freeride`; Japan/N-America use green/blue/black conventions; OpenSkiData stores `difficultyConvention` = `japan`/`europe`/`north_america` per area, VERIFIED on Kiroro: `runConvention: 'japan'`).
- `piste:grooming` = `classic`, `skating`, `classic+skating`, `mogul`, `backcountry` (OpenSkiData: for difficulty `expert/freeride/extreme` with no explicit grooming it assumes `backcountry`, VERIFIED in format source `Run.ts`).
- `gladed=yes` / `piste:gladed` (tree runs; OpenSkiData maps both to `gladed`), `piste:lit`, `piste:snowmaking`, `piste:oneway`, `piste:name`, `piste:ref`, `piste:patrolled`/`patrolled`, `area=yes` for polygon runs.
- Lifts: `aerialway=gondola|chair_lift|cable_car|drag_lift|t-bar|j-bar|platter|magic_carpet|rope_tow|zip_line|goods|station|mixed_lift`.
- Areas: `landuse=winter_sports` polygons; `site=piste` relations tie a ski area together; `route=piste` relations group ways of one named run.

### C2. OpenSkiData / OpenSkiMap (the shortcut)

Sources: `https://openskidata.org` (VERIFIED), `https://github.com/russellporter/openskidata-processor` (output description), `https://github.com/russellporter/openskidata-format` (MIT; TS types read today).

- **Downloads** (`https://openskidata.org` page, VERIFIED): GeoJSON + CSV for ski areas, runs, lifts, spots; plus `openskidata.gpkg` (all layers). Rebuilt daily, "automated downloading permitted at most once per day", formats "unstable", `metadata.json` for build time/feature counts/sizes.
- **Direct file URLs, VERIFIED live**: `https://tiles.openskimap.org/geojson/ski_areas.geojson`, `.../runs.geojson`, `.../lifts.geojson` (also `spots` per the site `[unverified]`). HTTP 200, `content-type: application/json`, `access-control-allow-origin: *`, `last-modified` 2026-11-30 00:56 GMT today. Sizes from `Content-Range` of a 1-byte range request: **ski_areas 21,401,226 B (21.4 MB)**, **runs 851,844,248 B (852 MB)**, **lifts 119,981,643 B (120 MB)**. (I fetched the ski_areas file once, 21 MB, slightly over the 20 MB scratch limit, inspected it and deleted it; I did not download runs or lifts.) These are way too large to commit or ship: the pipeline must stream (e.g. `ijson`) and filter.
- **Vector tiles**: TileJSON `https://tiles.openskimap.org/openskimap.json` (VERIFIED): `https://tiles.openskimap.org/openskimap/{z}/{x}/{y}.pbf`, z0-15, layers `runs`, `lifts`, `skiareas`, `spots`, attribution `<a href='https://openskimap.org'>OpenSkiMap.org</a>, <a href='https://openstreetmap.org'>OSM contributors</a>`. Good for a zero-pipeline v0 overlay; tile properties list not inspected `[unverified]`.
- **Ski area feature** (VERIFIED from the full file): 12,461 ski areas; JP 808, FR 1,088 (also US 2,430, DE 1,656, NO 1,451, CH 1,107). Properties: `id` (sha1-like), `name`, `type`, `places[]` (ISO 3166-2, localized), `status`, `sources` (OSM way/relation ids, skimap.org ids), `websites`, `activities`, `statistics` (per activity x difficulty: count, lengthInKm, min/max elevation, snowmaking length, combinedElevationChange; plus lifts by type), `wikidataID`, **`viewportHint`** (center, bearing, minCameraY, rotated width/height in m - a ready-made 3D camera framing for each resort), `runConvention`. Geometry: Point or Polygon/MultiPolygon (Kiroro, Rusutsu, Niseko United, Hakuba Happo-One/Iwatake/47/Goryu/Cortina/Norikura/Sanosaka, Tignes-Val d'Isere are polygons; some small areas such as Niseko Weiss, Hakuba Minekata, Hakuba Highland are Points with empty statistics = no mapped runs).
- **Run properties** (from `openskidata-format/src/Run.ts`, VERIFIED): `uses[]` (downhill, nordic, **skitour**, sled, hike, sleigh, ice_skate, snow_park, playground, connection, fatbike), `id`, `name`, `ref`, `status`, `description`, `difficulty`, `difficultyConvention`, `oneway`, `lit`, **`gladed`**, `patrolled`, `snowmaking`, `snowfarming`, `tunnel`, **`grooming`**, `skiAreas[]` (membership from site relation / landuse polygon / proximity), **`elevationProfile`** `{heights[], resolution, targetResolution}` (only LineStrings; elevations come from a DEM chosen in the processor config - README names Mapterhorn `https://tiles.mapterhorn.com/{z}/{x}/{y}.webp` as an example source, and the site attribution lists "© Mapterhorn"), `sources`, `websites`, `wikidataID`, `places`, optional `snowCoverHistory` (NASA VIIRS-derived, citation Riggs & Hall 2023), `viewportHint`. Geometry LineString or Polygon; runs are merged/split from OSM ways ("connected run segments with the same properties are merged"). Lifts similarly with elevation profile.
- **Derived numbers available on demand** (format library `ElevationProfile.ts`): ascent/descent, min/max elevation, vertical, **averagePitchInPercent / maxPitchInPercent at 25 m resolution** (`getPitchData`), inclined length - computable client-side from `heights` + geometry. So **per-run mean/max slope along the line is nearly free**; what OpenSkiData does not give is *terrain* slope/aspect across a polygon or off-piste zones, and per-run aspect/tree cover (we compute these).
- **Licence & attribution**: data = OSM-derived, ODbL ("free to use incl. commercially; share-alike if you distribute a modified version"). Attribution string from the site (VERIFIED, copy as is): `Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn`. Processor repo licence: not stated on the page (GitHub API returned no SPDX) `[unverified - treat as source-available, do not vendor code]`; the `openskidata-format` types are MIT.
- **Test on our targets (stats from the ski_areas file, VERIFIED)**:
  - Kiroro (`dc149ee3d21fe9e7835c7c46db72272c25a6c040`, Polygon, wikidata Q11297811, convention japan): downhill easy 17 / intermediate 12 / advanced 8 = 37 merged runs, elevation 523-1181 m.
  - Rusutsu (`24ee51415a84a991406320a88bd1bd2e7aa81030`, Polygon): easy 10 / intermediate 12 / advanced 5 = 27 runs, 422-988 m.
  - Niseko United (`7467b4b92b34f135e5a3258eee64b992f39c95f0`): 96 easy / 45 intermediate / 23 advanced = 164 runs, 257-1176 m (unusually many "easy": probably many short connectors/split segments).
  - Hakuba Happo-One (`071cfb8584ae4280b20fce6e0f9a4cabe8e00165`): 17 easy / 17 intermediate / 9 advanced / 1 other, 751-1829 m.
  - Tignes - Val d'Isere (`a6e33a705cdc20bfc2dfa1e690f066bd8e1caa5b`, Polygon): downhill 176 easy / 95 intermediate / 58 novice / 21 advanced / 9 other / 2 freeride / 1 expert (= 362 runs), up to 3,455 m, 1,559 m min.
  - Val d'Allos-La Foux: `freeride` 61 runs, 37.8 km - freeride-tagged runs exist in France.
  - Japan has **no `freeride` difficulty** in these Japanese areas (only easy/intermediate/advanced); off-piste in Japan appears as `backcountry` grooming or not at all.

### C3. Overpass (supplement)

- Policy (OSM wiki `https://wiki.openstreetmap.org/wiki/Overpass_API`, VERIFIED): main instance `https://overpass-api.de/api/interpreter` ~10,000 queries and 1 GB/day, max 10 minutes processing; "regular use should be scaled down by 100x"; send User-Agent/Referer; no parallel scripts; pause 30 s after HTTP 429/406; reported overloaded. Other free instances listed: VK Maps (Russia, no limits), Private.coffee (`https://overpass.private.coffee`, no rate limit, contact before large use), dresel.systems (free, 4 parallel/IP/region, daily updates), NextGIS (signup key). Paid/keyed: Geofabrik, Tracestrack, Overspan, Overpass.ch free tier 10k req/month, MapLark, Mapsource. `kumi.systems` is no longer in that list `[inference: may be gone]`.
- Live: one request returned `502 Gateway Timeout ... server currently at capacity` with a note that the endpoint is "intended for browser-based and human-operated" use (VERIFIED, then succeeded on retry after 5 s). Pipeline guidance: nightly batch, serial, UA with contact URL, exponential backoff, cache raw responses; prefer OpenSkiData dump and only use Overpass for gap-filling.
- Test results, `out tags` over a bbox, downhill ways only (VERIFIED, 3 queries):

| Area (bbox) | piste ways | downhill | lifts (aerialway ways) | difficulty tagged | named | `piste:grooming` | `gladed` | other |
|---|---|---|---|---|---|---|---|---|
| Kiroro (42.99-43.12N, 140.95-141.06E) | 68 | 67 | 19 (3 gondola, 11 chair, 5 station) | 67/67 (easy 29, intermediate 22, advanced 16) | 34/67 (30 with `name:en`) | 39/67 (classic 35, backcountry 3, mogul 1) | 0 | no expert/freeride tags; names Japanese |
| Rusutsu (42.70-42.78N, 140.87-140.96E) | 38 | 38 | 23 (14 chair, 4 gondola, 5 station) | 38/38 (incl. 5 expert, 1 freeride) | 38/38 (37 `name:en`) | 11/38 (all `backcountry`) | 2 | richer tagging than Kiroro |
| Val d'Isere area (45.38-45.50N, 6.88-7.05E) | 594 (491 downhill, 73 connection, 15 snow_park, 6 nordic, **2 skitour**, 4 hike) | 491 | 87 (39 chair, 12 magic carpet, 9 t-bar, 7 gondola, ...) | 482/491 (easy 205, intermediate 125, novice 75, advanced 34, **freeride 27**, expert 16) | 336/491 | 75/491 (classic 50, backcountry 24, mogul 1) | 0 | 62 `area` polygons; 76 `piste:lit` |

  Takeaways: Japan data is **adequate for resort runs** (difficulty complete, lifts present) but has far fewer `piste:grooming` and name tags than needed to separate "groomed vs ungroomed"; Rusutsu is tagged better than Kiroro. `gladed` is basically absent (2 of 38 in Rusutsu), so tree-run detection has to come from land cover (WorldCover) rather than tags. French areas have a real `freeride` and `skitour` class but few `gladed`. Way counts are higher than OpenSkiData's merged run counts (e.g. Kiroro 67 ways vs 37 runs) because OpenSkiData merges connected same-property segments.
- Extra Overpass query for polygons/areas: `way["landuse"="winter_sports"]`, `relation["site"="piste"]`, `relation["route"="piste"]` `[not run]`.

### C4. OpenSnowMap (`https://www.opensnowmap.org`)
VERIFIED: worldwide ski map (>100,000 km pistes), SnowMap/OSM layers, high-res relief for Switzerland and France, elevation profiles; credits OSM, ASTER, SRTM, EUDEM. The front page does not state licence or tile terms and links to a "data" page that I did not read; no stable tile API verified => **not used**. (`[unverified]` whether it offers extracts.)

### C5. Wikidata for resort metadata
OpenSkiData already carries `wikidataID` (Kiroro Q11297811). Wikidata is CC0; use the SPARQL/REST API only in the pipeline (not at runtime) for names (ja/en/fr), elevation, operator, website, inception. `[Wikidata query not run today]`.

### C6. ODbL compliance checklist (practical)
1. Show "© OpenStreetMap contributors" (link `https://www.openstreetmap.org/copyright`) in the map attribution control wherever OSM-derived data or basemap is displayed; add the OpenSkiData string above on piste views.
2. Our published per-resort JSON/GeoJSON is a **Derivative Database** of OSM/OpenSkiData data: publish it under **ODbL 1.0** (state this in the repo `DATA_LICENSE`/README and in a `LICENSE-DATA` file, keep the code under a separate licence e.g. MIT). Share-alike applies to the database we publish, not to the app code (code = "Produced Work" consumer; the rendered map is a Produced Work needing only attribution) `[standard ODbL reading; not legal advice]`.
3. Mixed-in non-ODbL data (DEM-derived slope/aspect, WorldCover classes, Wikidata) is kept in **separate files/properties** with their own attribution so the ODbL scope stays clear (collective database vs derivative database).
4. Keep a `NOTICE`/`ATTRIBUTION.md` listing: OSM, OpenSkiData, Mapterhorn + national DEM producers, Copernicus/ESA WorldCover (if used), GSI, IGN, basemap provider. Include dataset build date and OSM data timestamp (`metadata.json` of OpenSkiData).
5. Respect their access rules: OpenSkiData download max once per day; Overpass UA + backoff; OpenFreeMap no bulk; Mapterhorn bulk via PMTiles not tile scraping.
6. Do not strip `sources` ids (OSM way/relation ids) from derived features - helps users trace and edit in OSM.
7. Do not present OSM-derived piste difficulty/grooming as safety information; add a no-avalanche-safety disclaimer.

---------------------------------------------------------------------

## D. Browser 3D (MapLibre GL JS)

### D1. Version and capabilities (VERIFIED from `https://api.github.com/repos/maplibre/maplibre-gl-js/releases`, `CHANGELOG.md`, `npm view maplibre-gl`)
- Latest **v6.20.0 (2026-11-27)**; v6.19.0 2026-11-17; v5.24.1 2026-11-11 (5.x backports continue). v6.0.0 breaking changes (changelog): **ESM-only** (no UMD bundles; `maplibre-gl.mjs`), **WebGL1 dropped, WebGL2 required**, `Map` composes `Camera` (no `map.transform`), style-spec v25 stricter on legacy expressions, TS target ES2022. Fine for a new Vite project; pin `maplibre-gl@^6.20`.
- `raster-dem` + `map.setTerrain({source, exaggeration})` (terrain since 2.2.0; exaggeration >= 0, default 1). Recent terrain fixes in 6.x: camera clamping above terrain, gesture/jump fixes, markers/popups occlusion via CPU ray walk, `centerClampedToGround`, DEM sample alignment with hillshade. Experimental `CustomLayerInterface.renderToTerrainTile` (6.x) for GPU draping of custom layers.
- **hillshade layer**: paint props (VERIFIED, style spec layers page): `hillshade-method` = `standard` | `basic` | `combined` | `igor` | `multidirectional` (since 5.5.0); `hillshade-illumination-direction` (numberArray 0-359, default 335), `hillshade-illumination-altitude` (numberArray 0-90, default 45; multiple values only with `multidirectional`), `hillshade-illumination-anchor` (`map`|`viewport`, default viewport - **set `map`** so lighting is tied to north not the screen), `hillshade-exaggeration` (0-1, default 0.5), `hillshade-shadow-color`/`-highlight-color` (colorArray; multiple with multidirectional), `hillshade-accent-color`, `resampling` (`linear`|`nearest`, 5.20.0). 512 px tile hillshade appearance changed in 5.5.0 (changelog).
- **color-relief layer** (since 5.6.0): `color-relief-color` = an expression of `["elevation"]` (e.g. `["interpolate",["linear"],["elevation"],1000,"#...",2000,"#..."]`), `color-relief-opacity`; data-driven styling beyond elevation not supported. Great for treeline/altitude bands, and (note) the `elevation` expression is **not** the same as slope.
- **No native slope-angle or aspect layer** - layer type enum is background, fill, line, symbol, raster, circle, fill-extrusion, heatmap, hillshade, color-relief (VERIFIED). Multidirectional/igor hillshade only approximate slope visually.
- **Globe/projection**: `projection: {type: "globe"}` supported; sky: `map.setSky({...})` supports atmosphere/horizon blend/fog and sky colors (sky shown on globe from 6.x; changelog entries "Show the sky in globe view"). Sky property names were not read from the spec page today `[unverified; use `sky-color`, `horizon-color`, `fog-color`, `fog-ground-blend`, `horizon-fog-blend`, `sky-horizon-blend`, `atmosphere-blend` from memory]`.
- **Performance on phones** `[unverified in this research, no device test]`: terrain re-renders the vector layers into render-to-texture tiles; keep DEM `tileSize` 512 with `maxzoom` capped, limit pitch <= 75-80 deg, avoid heavy symbol layers, use `maxTileCacheSize`, set `pixelRatio` cap (e.g. <= 2). Mapterhorn 512 px WebP tiles are 100-150 KB: roughly 1-2 MB DEM per resort view.
- **Known bug classes** (changelog, recent): terrain flat at low zoom when DEM minzoom > 0 (fixed), camera drops to sea level while terrain loads (fixed), `vertical-perspective` blank above z16 (fixed 6.20), hillshade artefacts on mobile GPUs at high zoom (fixed), Safari 26.6 stops loading tiles after backgrounding (worked around). Pin to latest 6.x and keep a smoke test.

### D2. Slope-angle and aspect shading options
1. **Precomputed overlay per resort (recommended v0)**: Python reads DEM (Mapterhorn z14-16 tiles stitched, or GSI/IGN direct), computes Horn slope + aspect, writes an RGBA PNG (e.g. slope bands: <25 transparent, 25-30 yellow, 30-35 orange, 35-40 red, 40-45 purple, >45 dark; opacity encodes slope; aspect via second PNG or hue ring) in Web Mercator aligned to a bbox. MapLibre: `{type:"image", url, coordinates:[[w,n],[e,n],[e,s],[w,s]]}` + `raster` layer, drapes automatically on terrain. Size: a 4x6 km resort at 5 m = 800x1200 px, PNG with 8-bit palette about 100-300 KB; for crisp zoomed views split into z14 raster tiles or use a single image at 2-4 m. Pros: deterministic, works offline, can embed ski-specific classes; Cons: static resolution, no interactivity unless we also ship a 16-bit slope grid.
2. **Client-side from DEM via `addProtocol`**: custom protocol `slope://{z}/{x}/{y}` fetches the DEM tile, decodes terrarium (`R*256+G+B/256-32768`), computes slope/aspect with a 3x3 kernel (needs 1-px border from neighbours; with 512 px tiles the edge artefact is small), outputs RGBA via OffscreenCanvas/ImageData, registered as a `raster` source. Zoom-adaptive and interactive (threshold sliders by re-colouring via a LUT). Costs CPU on phones; do it in a Worker. `maplibre-contour` (BSD-3, v0.2.0 published 2026-11-22; the onthegomap library, VERIFIED on npm/GitHub) shows the exact pattern (DemSource + protocol, worker decode) and also provides **contour lines** as vector tiles from the same DEM - useful for a "contours" toggle. I found **no** maintained `maplibre-gl-terrain-analysis` package on npm (name does not exist), so plan to write the ~150 lines ourselves.
3. **Custom layer shaders**: a `CustomLayerInterface` WebGL layer sampling the DEM texture and colouring by slope in the fragment shader (experimental `renderToTerrainTile` allows draping). Highest quality/performance, most complex, API experimental; not for v0.
4. **Ready-made raster overlays** as stop-gaps: IGN `GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN` WMTS (France) and GSI slope map 傾斜量図 (Japan) - official, free, but not ski-specific classes and not draped consistently with our DEM; fine as v0-minus.

### D3. Sun/shade by time of day
- `suncalc` v2.1.4 (BSD-2; `npm view suncalc`, VERIFIED) `SunCalc.getPosition(date, lat, lon)` -> azimuth (rad, from south, clockwise-west in the original lib; convert to compass: `deg = azimuth*180/PI + 180`) and altitude. Map to `hillshade-illumination-direction = compass azimuth`, `-altitude = altitude deg`, anchor `map`. Add a time slider (and day-of-year). The standard MapLibre hillshade is **shading by orientation only** - it does not know about cast shadows from other ridges.
- True cast shadows: (a) **Python-precomputed shadow masks** per resort for fixed times (say 09:00, 11:00, 13:00, 15:00 local on a reference date + one mid-winter and one March date): ray-march or horizon-angle method on the 5-10 m DEM, store as small 1-bit/8-bit PNGs overlaid on terrain - this also yields "sun hours per day" per piste, a core powder-quality feature (powder lasts on north/shaded aspects). Output size per time step about 50-150 KB. (b) Browser: `mapbox-gl-shadow-simulator` / ShadeMap (npm 0.68.2, `UNLICENSED`, README requires `apiKey` obtained from shademap.app) => **EXCLUDED (key)**. (c) A custom WebGL shadow-map pass over terrain: possible but significant work, later.
- Horizon-angle approach (cheap and good): for each cell compute the max elevation angle along 16-32 azimuth rays to 5-10 km; a cell is sunlit when sun altitude > horizon angle at the sun's azimuth. One precompute of the horizon table gives all times of day/year at runtime (store 16 azimuths x 8 bit per cell at 10-20 m grid; for a 6x6 km resort ~ 600x600x16 = 5.8 MB raw, compressible; trade down to 24-30 m grid). Good "later" feature.

### D4. Alternatives (brief)
- deck.gl `TerrainLayer` (MIT): flexible (Martini/Delatin meshes, texture draping, custom shaders), integrates with MapLibre as a basemap; heavier bundle (~800 KB+), more code for labels/lines. Pros: shader control for slope colouring; cons: duplicated camera/tiles and loses MapLibre's terrain-aware symbol/line draping.
- CesiumJS (Apache-2): full 3D globe, shadows, great terrain mesh, but 3-4 MB bundle, quantized-mesh format (Cesium ion needs token; self-hosted terrain needed), heavy on phones. Overkill.
- three.js custom: maximum control (true shadows), highest effort. Not v0.
- Verdict: stay on MapLibre.

### D5. Draping lines and labelling
- Pistes/lifts as GeoJSON `line` layers on terrain: MapLibre drapes line, fill, circle, symbol and raster layers over the terrain mesh automatically when `terrain` is set. Lines tend to look thin on steep slopes at high pitch; use `line-width` interpolated by zoom, `line-blur`, a white casing layer, and `line-join: round`. Use `line-gradient` (requires `lineMetrics: true` on the GeoJSON source) to colour a run by elevation/slope along its length. Lift lines: dashed `line-dasharray` with `line-color` dark grey and a symbol with `symbol-placement: line` for name labels.
- Labels: `symbol` layers with `text-field` (`["coalesce",["get","name:en"],["get","name"]]`), `text-font` from the basemap glyph server (OpenFreeMap fonts, VERIFIED URL above - Noto Sans variants, need to check CJK glyph availability for Japanese run names `[unverified]`; Japanese names may render missing glyphs if the font stack lacks them, OpenMapTiles-style `localIdeographFontFamily` (MapLibre option) falls back to system CJK fonts on-device and is the standard fix). For terrain-aware label placement use `text-pitch-alignment: viewport` and `symbol-z-elevate` if available `[unverified]`.
- Markers behind terrain are hidden by a CPU ray-walk in recent releases (changelog 6.x).

---------------------------------------------------------------------

## E. Python side (pipeline, `uv`)

### E1. Recommended libraries
| Need | Choice | Notes |
|---|---|---|
| COG windowed reads (Copernicus, WorldCover) | `rasterio` (via `uv run --with rasterio`) | VERIFIED: 0.3-0.6 s per resort window, anonymous. Wheels bundle GDAL, no system install (gdalinfo not present on this Mac). |
| DEM tiles (Mapterhorn/GSI/AWS) | `httpx`/`requests` + `Pillow`/`numpy` (WebP/PNG decode) + terrarium formula `h = R*256 + G + B/256 - 32768` | Zero GDAL; reuses exactly what the browser sees. Use z14-16 stitched mosaic; cache on disk, UA string, <= few hundred tiles per resort. |
| Slope/aspect | plain `numpy` Horn kernel (verified run: Val d'Isere GLO-30 window, 28.4% of cells > 30 deg, median 22.1 deg; cell size from latitude: dx = res*111320*cos(lat), dy = res*110540) | 15 lines of code; avoid heavy deps. Aspect = `atan2(-dzdx, dzdy)` converted to compass; mask slope < 3-5 deg as flat. |
| Terrain analysis extras | `richdem` (GPL-3, curvature/flow, build trouble on wheels `[unverified]`), `xdem` (LGPL, elevation differencing/coreg; heavy), `whitebox` (Rust/Python wrapper: viewshed, horizon angle, hillshade; downloads a binary, Windows/macOS ok `[unverified]`) | Not needed for v0. For horizon/shadow masks write numpy (vectorised ray march) first; consider `whitebox` only if too slow. |
| Per-piste stats | `shapely` + `numpy`: sample DEM at 10-25 m along each run line (or use OpenSkiData `elevationProfile`), compute mean/max slope of the *terrain* in a 20-30 m buffer (not the line gradient), dominant aspect (circular mean weighted by slope, plus 8-bin histogram), vertical drop, fall-line length, sun exposure | Keep per-run output <= 150 bytes. |
| Tree/forest | **ESA WorldCover 2021 v200** 10 m COG: `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{N|S}{lat}{E|W}{lon}_Map.tif` (3x3 deg tiles named by SW corner, lat/lon multiples of 3: e.g. `N42E141`, `N42E138`); HEAD 200 and windowed rasterio read of Kiroro area worked anonymously (VERIFIED): classes there: 10 (tree cover) 274,555 px, 30 (grassland) 27,741, 80 (water) 62, 50 (built-up) 42. Licence CC BY 4.0, attribution "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium" `[unverified text; licence per ESA, verify before shipping]`. | 10 m, based on 2021 imagery: forest-edge accuracy 1-2 pixels, no distinction between open glades and dense stands inside class 10. Use per-run "% tree cover within 15 m buffer" and per-cell tree mask for "gladed/tree-run" inference. |
| Geometry | `shapely`, `pyproj`, `geopandas` (optional), `ijson` for streaming the 852 MB runs file | Filter runs by `skiAreas[].properties.id`. |
| PMTiles/MVT decoding | `pmtiles` python package, `mapbox_vector_tile` | If using OpenSkiMap vector tiles. |

Copernicus GLO-30 vs Mapterhorn for the pipeline: GLO-30 is a global 30 m **surface** model (DSM). Mapterhorn is a mosaic of bare-earth DTMs at 1-10 m in Japan/France. Use Mapterhorn tiles for slope analysis; keep GLO-30 as the offline-reproducible fallback (e.g. CI reproducibility, and as the model for "a source whose licence is simple"). Both anonymous.

### E2. Output sizes (lean repo)
Targets per resort, JSON gzip-friendly, keep the repo < ~50 MB total for 100 resorts:
- `resort.json` (metadata: id, name ja/en/fr, centre, viewportHint, elevation range, sources, build date): 2-5 KB.
- `pistes.geojson` (runs with 5-6 decimal coordinates, props: id, name, difficulty, grooming, gladed, uses, slope/aspect/tree stats): Kiroro-size 40-80 KB, Val d'Isere-size 300-600 KB raw (about 4x smaller gzipped; GitHub Pages serves gzip). Round coordinates to 5 decimals (~1 m), drop `elevationProfile.heights` into a compact stat or an int array at 25 m.
- `lifts.geojson`: 10-40 KB.
- Slope/aspect overlay PNG(s): 100-300 KB each (palette PNG) or WebP.
- Sun/horizon tables (later): 0.3-3 MB per resort; consider storing as one 8-bit PNG.
- Do not commit raw dumps or cached DEM tiles (`data/cache/` in `.gitignore`); commit only the built `public/data/**` or publish via a release/Pages artifact.

---------------------------------------------------------------------

## Recommended stack (concrete)

**v0 (tonight)**
1. Front end: Vite + TS + `maplibre-gl@^6.20.0` (ESM, WebGL2) + `suncalc@2.1.4` + `pmtiles@4.5.0` (only if self-hosting tiles later).
2. DEM source (browser), Japan + Alps:
```js
map.addSource("dem", {
  type: "raster-dem",
  tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
  encoding: "terrarium",
  tileSize: 512,
  maxzoom: 16,            // Japan; use 17 for the Alps (Val d'Isere z17 = 200, z18 = 404)
  attribution: "<a href='https://mapterhorn.com/attribution'>© Mapterhorn</a>"
});
map.setTerrain({ source: "dem", exaggeration: 1.2 });
```
   Fallback source (on 3 consecutive tile errors): `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, `encoding:"terrarium"`, `tileSize:256`, `maxzoom:15`. Japan-only second fallback: `https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png`, `encoding:"custom"`, `redFactor:655.36`, `greenFactor:2.56`, `blueFactor:0.01`, `baseShift:0`, `tileSize:256`, `maxzoom:14`.
3. Basemap: `style: "https://tiles.openfreemap.org/styles/liberty"` (then add our hillshade/terrain/piste layers on top); fallback `https://tiles.versatiles.org/assets/styles/colorful/style.json`; GSI std raster `https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png` as an additional Japan option (tileSize 256, maxzoom 18).
4. Shading: `hillshade` layer from the same `dem` source: `hillshade-method: "multidirectional"` (or `igor`), `hillshade-illumination-anchor: "map"`, direction/altitude from `suncalc`; `color-relief` for altitude bands/treeline hint (treeline in Hokkaido about 1,000-1,300 m vs Alps about 2,100-2,400 m: use per-region constants `[unverified]`).
5. Pistes/lifts/ski areas: pipeline script reads OpenSkiData `ski_areas.geojson` (21 MB) once per day, picks target areas by id/bbox/country (JP-01, JP-02 .. region ISO 3166-2 filters; FR-ARA, FR-PAC), streams `runs.geojson`/`lifts.geojson` (852 MB/120 MB; run only in CI/local, max once per day), and writes small per-resort GeoJSON. Overpass only for gap-filling.
6. Slope/aspect overlay: Python numpy Horn on Mapterhorn z15/16 mosaic (decode terrarium) -> RGBA PNG + `image` source per resort. In-browser `addProtocol` version later.
7. Per-run stats: OpenSkiData `elevationProfile` (mean/max pitch at 25 m) + terrain-slope/aspect/tree-cover from our DEM/WorldCover, written into piste properties.
8. Powder ranking inputs (v0): aspect (shaded N/NE in northern hemisphere preserve snow), slope band (25-40 deg), tree cover/gladed (wind protection), `grooming` (ungroomed/backcountry = powder-capable), sun-hours when added.

**Later**
- Self-hosted Mapterhorn PMTiles extract per region (sources & licence above) to remove dependency on the public endpoint; Protomaps/OpenFreeMap-extract basemap as PMTiles.
- Horizon-angle table + shadow masks per resort; custom-layer shader for slope/aspect; `maplibre-contour` contours; IGN ortho/GSI seamlessphoto drape toggle; compare OpenSkiMap vector tiles vs our own tiles.

### Attribution strings (paste-ready)
- Map control (combined, short): `© OpenStreetMap contributors | OpenFreeMap © OpenMapTiles | Terrain: © Mapterhorn (sources incl. 国土地理院, IGN, swisstopo, BEV) | Piste data: OpenSkiData / OpenSkiMap.org`
- Mapterhorn: `<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>`
- OpenSkiData (full, from their site): `Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn`
- OpenFreeMap (from TileJSON): `<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>`
- GSI: `<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a> / 出典: 国土地理院`
- IGN: `© IGN - Licence Ouverte 2.0 (Etalab)` `[wording from memory; mapterhorn catalogue confirms licence name]`
- AWS terrain fallback: `Terrain: Mapzen/Tilezen terrain tiles (SRTM, EU-DEM, ... see https://github.com/tilezen/joerd/blob/master/docs/attribution.md)`
- Copernicus (if used): `Contains modified Copernicus DEM data; accessed 2026-11-30 from https://registry.opendata.aws/copernicus-dem`
- WorldCover (if used): `© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium` `[unverified]`
- VersaTiles fallback: `© OpenStreetMap contributors, VersaTiles` `[unverified exact wording]`

### Licence compliance checklist (summary)
- [ ] OSM + OpenSkiData: ODbL; publish derived per-resort data under ODbL with attribution; keep OSM ids; separate non-ODbL layers.
- [ ] Mapterhorn: link attribution; list underlying sources (generate from `attribution.json`); respect each source licence (GSI terms, Etalab/Licence Ouverte 2.0, CC BY 4.0, swisstopo OGD).
- [ ] GSI: "国土地理院"/"地理院タイル" credit with link; real-time loading only (no mass prefetch).
- [ ] OpenFreeMap: no bulk scraping; keep ordinary map usage; keep the attribution control visible; be prepared to switch to fallback or self-host.
- [ ] Overpass/OpenSkiData: UA, backoff, <= 1 dump/day, cache.
- [ ] No API keys anywhere (ShadeMap, Stadia, MapTiler, Mapbox excluded).
- [ ] Disclaimer: not an avalanche or safety product; terrain data resolution limits.
- [ ] Repo layout: `LICENSE` (code, e.g. MIT), `LICENSE-DATA` (ODbL for derived data), `ATTRIBUTION.md`.

---------------------------------------------------------------------

## Tested-calls table (all 2026-11-30)

| # | Request | Result |
|---|---|---|
| 1 | AWS terrarium `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/909/403.png` | 200 image/png 55 KB; GET has `Access-Control-Allow-Origin: *`; header `x-amz-meta-x-imagery-sources: srtm/N35E139.tif, gmted/..., etopo1/...` |
| 2 | AWS terrarium z15 Kiroro `15/29218/12032.png` | 200, 77 KB |
| 3 | AWS terrarium z16 `16/58204/25720.png` | 404 (max z15) |
| 4 | Mapterhorn `https://tiles.mapterhorn.com/tilejson.json` | 200 text/plain, CORS `*`; terrarium, tileSize 512 |
| 5 | Mapterhorn tiles Kiroro z12/z14/z15/z16 | 200 image/webp, 138/143/148/137 KB; z17 and z18 = 404 |
| 6 | Mapterhorn Hakuba z16 (57858/25576) | 200 155 KB; z17 404 |
| 7 | Mapterhorn Val d'Isere z14, z17 | 200 150 KB, 103 KB; z18 404 |
| 8 | `https://download.mapterhorn.com/attribution.json` | 200 application/json 94,917 B, 151 sources |
| 9 | `https://download.mapterhorn.com/planet.pmtiles` HEAD | 200, 355,579,263,191 B |
| 10 | GSI `dem_png` z14 Kiroro/Hakuba | 200 image/png 97-101 KB, CORS `*` |
| 11 | GSI `dem5a_png` z15 Hakuba (28929/12788) | 200 98 KB |
| 12 | GSI `dem5a_png` z15 Niseko (29189/12057) and Kiroro (29218/12032) | 404 application/xml |
| 13 | GSI `std` z10 | 200 100 KB CORS `*` |
| 14 | OpenFreeMap `styles/liberty`, `styles/positron`, `planet` TileJSON | 200, CORS `*`; maxzoom 14; planet tiles versioned `20261122_124456_pt` |
| 15 | VersaTiles `tiles/osm/9/265/180`, `styles/colorful/style.json`, `tiles/hillshade-vectors/8/130/90` | 200 each, CORS `*` |
| 16 | OpenTopoMap `tile.opentopomap.org/10/527/361.png` | 200 image/png 45 KB, CORS `*` |
| 17 | IGN WMTS GetCapabilities; ortho tile z14; PLAN IGN tile z14; WMS GetCapabilities; WMS GetMap elevation (x-bil 32-bit) | 200 each, CORS `*`, no key; `ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW` tile test = 400 (my request params, not investigated) |
| 18 | OpenSkiMap `geojson/ski_areas.geojson` GET (21,401,226 B, downloaded once then deleted) | 200 application/json, CORS `*`, 12,461 features |
| 19 | OpenSkiMap `runs.geojson` / `lifts.geojson` 1-byte range | 206; sizes 851,844,248 / 119,981,643 B; last-modified 2026-11-30 |
| 20 | `https://tiles.openskimap.org/openskimap.json` | 200 TileJSON, z0-15, layers runs/lifts/skiareas/spots |
| 21 | Protomaps `https://build.protomaps.com/20261130.pmtiles` HEAD; `build-metadata.protomaps.dev/builds.json` | 200; 139,949,517,460 B; 62 builds listed |
| 22 | Copernicus GLO-30 tile N45E006 HEAD; N43E140 HEAD | 200; 42.3 MB / 7.9 MB; `Accept-Ranges: bytes` |
| 23 | rasterio windowed reads Copernicus (Val d'Isere, Kiroro) | OK 0.6 s / 0.3 s, anonymous |
| 24 | WorldCover `N42E138` HEAD; rasterio window Kiroro | 200; read OK 0.3 s; class histogram as above |
| 25 | Overpass x3 (Kiroro 502 busy then retried OK; Val d'Isere; Rusutsu) | 3 small `out tags` queries + 1 retry; data in section C3 |
| 26 | GitHub API (releases, contents, licences), `npm view` | maplibre-gl 6.20.0; maplibre-contour 0.2.0; suncalc 2.1.4; pmtiles 4.5.0; @protomaps/basemaps 5.7.2; geotiff 3.0.5 (MIT); mapbox-gl-shadow-simulator 0.68.2 UNLICENSED |

Roughly 45 HTTP calls to third parties in total, all paced; no keys or sign-ups.

---------------------------------------------------------------------

## Open questions / follow-ups

1. Mapterhorn hot-linking: no explicit policy; consider contacting the project and plan a PMTiles extract plus our own tiny per-resort DEM fallback. Measure real extract sizes (needs the `pmtiles` CLI, not installed here).
2. What resolution does Mapterhorn actually serve at Kiroro/Niseko/Hakuba (1, 5 or 10 m)? Compare a Mapterhorn z16 decode to GSI `dem_png` z14 and `dem5a_png` in a numeric test (the Mapterhorn z17 404 hints at 10 m classes in Hokkaido).
3. OpenSkiMap vector-tile feature properties and whether they carry `elevationProfile` / `gladed`: inspect one tile (needs `mapbox_vector_tile`).
4. `runs.geojson` is 852 MB: confirm `gzip`/`Accept-Encoding` behaviour and whether a per-country subset exists; otherwise cache one filtered copy per day in CI.
5. Confirm the OpenSkiData licence statement in the file/`metadata.json` (ODbL) and the exact licence of `openskidata-processor` (GitHub API gave none).
6. IGN 2026 policy: confirm in writing that WMTS/WMS on `data.geopf.fr` remains key-less; check quotas.
7. Verify sky properties and `symbol-z-elevate` against the current style spec; measure terrain frame rate on a mid-range phone with 512 px DEM at pitch 70.
8. Japanese glyph coverage for OpenFreeMap fonts, and the right `localIdeographFontFamily` setting.
9. Decide the slope colour classes (25/30/35/40 deg bands) and aspect encoding with the product owner; decide whether treeline constants are per region.
10. Wikidata queries for resort names/ids, and mapping of OpenSkiData ids (hash of the feature, so unstable on change per the format doc) to a stable internal slug (use OSM way/relation id from `sources` or wikidata id).
