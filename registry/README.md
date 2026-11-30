# Resort registry

`resorts.json` is the source of truth for every later pipeline stage: which
resorts exist, where their ski terrain is, and their base / mid / top
elevation. `seed.json` is the hand-kept list of search hints. Python access:

```python
from powder_atlas.registry.load import load_registry

registry = load_registry()  # validated pydantic models
registry.by_id()["kiroro"].elevation.top_m
```

## How it is built

```bash
uv run python -m powder_atlas.registry.build
```

The builder reads `seed.json`, resolves every entry against open data and
writes `resorts.json`. Responses are cached in `data/cache/registry/`
(git-ignored); delete that folder to force a refresh. Requests send the
generic User-Agent `powder-atlas/0.1 (open-source research)`, wait at least 2 s
between requests to a host (5 s for Wikidata) and are not retried.

Steps:

1. **OpenSkiMap ski areas** (`ski_areas.geojson`, about 21 MB, streamed with a
   60 MB cap). Each seed entry names one or more ski-area ids (8+ character
   prefixes) or a name regex plus a box. Per area the dump gives name, centre
   of the lifts and runs, boundary polygon (or a viewport size when there is
   no polygon), lift and downhill-run counts, and min/max elevation of lifts
   and downhill runs.
2. **Wikidata** (`wbgetentities`, `wbsearchentities`): QID, `ja` / `fr`
   labels, coordinates and elevation claims. A QID is accepted only if its
   coordinate is within 25 km of the ski terrain.
3. **Open-Meteo Elevation API** (Copernicus DEM, key-less, batched): DEM
   elevation at each resort point as a sanity check.
4. Assembly and flags.

Field rules:

- `lat`, `lon`: weighted centre of the OpenSkiMap area(s) (centre of lifts and
  runs, not the village). Where several resorts share one OpenSkiMap area
  (`val-disere`, `tignes`, `flaine`), `seed.json` sets `point_wikidata` and the
  point comes from that Wikidata item (`provenance.lat_lon = "wikidata"`).
- `base_m`: lowest downhill piste (`base_from: "runs"`, the default; falls
  back to lifts). Valley-access gondolas often reach far lower than anything
  you can ski, so the lowest lift is not the default. `la-grave` uses
  `"lifts"` because its cable car is the real base. The lift minimum is
  reported in `notes` when it differs from the piste minimum by more than 100 m.
- `top_m`: highest of lifts and downhill runs. `mid_m`: midpoint of base and
  top, rounded to 5 m.
- `bbox`: envelope of the area boundary polygon(s) (or the viewport box where
  no polygon exists), padded 300 m. It contains the point by construction.
- `lift_count`, `run_count`: OpenSkiMap counts (all lift types, downhill runs).
- `notes` also records cross-check failures: DEM at the point more than 100 m
  outside the base/top range, or Wikidata elevation claims all outside it.

## Sources and licences

| Source | Used for | Licence |
|---|---|---|
| OpenStreetMap contributors, via OpenSkiMap / openskidata | ski areas, lifts, runs, elevations, counts | ODbL 1.0 |
| Wikidata | QIDs, `ja` / `fr` labels, point for shared areas, elevation cross-check | CC0 |
| Open-Meteo Elevation API (Copernicus DEM) | DEM sanity check at the point | CC BY 4.0 |

`resorts.json` is a derived database of OpenStreetMap data and is therefore
shared under the ODbL 1.0 (share-alike). Any reuse must credit
"© OpenStreetMap contributors" and keep the same licence for the derived data.
The code in this repository stays MIT.

Not used: OpenSkiMap's vector tiles (their content says they are for
openskimap.org only) and the Overpass API (the public endpoints were at
capacity when the registry was built; it remains an option for per-lift detail).

## Adding a resort

1. Find the ski area in the OpenSkiMap dump
   (`data/cache/registry/ski_areas.geojson`) by name and copy an 8+ character
   id prefix, or write an `openskimap_match` (regex + `[south, west, north,
   east]` box).
2. Add an entry to `seed.json` (id in kebab-case, name, country, region, ids,
   notes). Optional: `wikidata` (verified QID), `wikidata_search`,
   `point_wikidata`, `base_from`, `admin`.
3. Run the builder, then `uv run pytest`. New regions need a box in
   `tests/registry/test_registry_data.py` and a value in
   `powder_atlas.registry.models.Region`.

## Data-quality caveats

- Japan: OSM piste mapping is sparse at some areas, so run counts are low
  (Hakkoda: one ropeway and one run; Rusutsu 27 runs). Elevations are
  lift/piste based and still reasonable. Counts are not a size measure.
- Combined areas (Niseko United, Shiga Kogen, Kagura, Madarao, Myoko) are
  merges of several OpenSkiMap areas; base is the lowest part of any of them.
- Shared domains: `val-disere` and `tignes` carry identical elevations, bbox
  and counts (Espace Killy); `flaine` covers all of Le Grand Massif, so its
  base (about 680 m) is Samoens, not the Flaine station.
- Several French areas include valley stations in the lowest-lift figure;
  Alpe d'Huez, Les Deux Alpes, Meribel and La Rosiere differ by more than
  100 m between lifts and pistes (see `notes`).
- Top elevations come from OSM lift and run geometry with elevations from the
  OpenSkiMap processor. Chamonix (Grands Montets) lift statistics miss the top
  cable car (highest piste, 3232 m, is used). Avoriaz top (2250 m) is below
  Wikidata's 2466 m: flagged in `notes`.
- `alta` base is the lowest downhill piste; its lowest lift is at 2602 m.
- Names, coordinates and elevations are from open data only.
