/**
 * Single place for every external map source and its attribution.
 *
 * Verified key-less with curl on 2026-11-30 (User-Agent
 * "powder-atlas/0.1 (open-source research)"):
 *  - https://tiles.openfreemap.org/styles/positron -> 200, access-control-allow-origin: *
 *  - https://tiles.mapterhorn.com/{z}/{x}/{y}.webp -> 200, access-control-allow-origin: *
 *    (tilejson: encoding terrarium, tileSize 512; z12 tiles present for Alps and Japan)
 *  - fallback: https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png
 *    -> 200, access-control-allow-origin: * (256px, maxzoom 15)
 *  - https://tiles.openfreemap.org/styles/dark -> 200 (same glyphs and font as positron)
 *
 * Mapterhorn tiles checked again on 2026-11-30 with `curl -I`, at Kiroro, Niseko, Hakuba,
 * Val d'Isere and Alta: z13, z14, z15 and z16 all 200; z17 is 200 only at Val d'Isere
 * (404 in Japan and Utah). So maxzoom is 15: every resort has tiles there, MapLibre
 * overzooms above it, and one value works for both regions. z16 would add detail in the Alps.
 *
 * Fallback rules. DEM: the 3D view switches to AWS Terrain Tiles by itself when the first
 * Mapterhorn tile fails (see lib/demFailover.ts). In Japan that fallback is SRTM 30 m, so
 * the terrain is coarser. Basemap: OpenFreeMap only. VersaTiles
 * (https://tiles.versatiles.org/assets/styles/colorful/style.json) is the documented
 * manual fallback: change BASEMAP_STYLE_URL; it is not switched automatically.
 * Licences are unconfirmed; see TODOs.
 */

export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
export const BASEMAP_STYLE_DARK_URL = 'https://tiles.openfreemap.org/styles/dark';

/** Light basemap, or the dark one when the visitor prefers a dark colour scheme. */
export function basemapStyleUrl(prefersDark: boolean): string {
  return prefersDark ? BASEMAP_STYLE_DARK_URL : BASEMAP_STYLE_URL;
}

export interface DemSource {
  readonly tiles: readonly string[];
  readonly encoding: 'terrarium' | 'mapbox';
  readonly tileSize: 256 | 512;
  readonly maxzoom: number;
  readonly attribution: string;
}

export const DEM: DemSource = {
  tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
  encoding: 'terrarium',
  tileSize: 512,
  maxzoom: 15,
  // TODO confirm
  attribution: 'Terrain: <a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">© Mapterhorn</a>',
};

export const DEM_FALLBACK: DemSource = {
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: 15,
  // TODO confirm
  attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen / AWS Terrain Tiles</a> (SRTM, GMTED, ETOPO1 and others)',
};

/** Runs and lifts in the 3D view. */
export const RUNS_ATTRIBUTION =
  'Runs and lifts: <a href="https://openskimap.org" target="_blank" rel="noopener">OpenSkiMap</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL)';

/** Basemap attribution is supplied by the OpenFreeMap style itself; kept here for the footer. */
// TODO confirm
export const BASEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

/** Footer attribution slots. Plain text and links only; the map's own control shows the live attributions. */
export interface AttributionLink {
  readonly label: string;
  readonly href: string;
}
export const FOOTER_ATTRIBUTION: Readonly<Record<'basemap' | 'terrain' | 'weather' | 'osm' | 'runs', readonly AttributionLink[]>> = {
  basemap: [
    { label: 'OpenFreeMap', href: 'https://openfreemap.org' },
    { label: 'OpenMapTiles', href: 'https://www.openmaptiles.org/' },
  ],
  terrain: [
    { label: 'Mapterhorn', href: 'https://mapterhorn.com/attribution' },
    { label: 'AWS Terrain Tiles', href: 'https://registry.opendata.aws/terrain-tiles/' },
  ],
  weather: [{ label: 'Weather data by Open-Meteo.com', href: 'https://open-meteo.com/' }],
  osm: [{ label: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' }],
  runs: [
    { label: 'OpenSkiMap', href: 'https://openskimap.org' },
    { label: 'OpenSkiData (ODbL)', href: 'https://openskidata.org' },
  ],
};
