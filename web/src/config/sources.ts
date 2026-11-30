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
 * Licences are unconfirmed; see TODOs.
 */

export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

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
  maxzoom: 12,
  // TODO confirm
  attribution: '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">Mapterhorn</a>',
};

export const DEM_FALLBACK: DemSource = {
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: 15,
  // TODO confirm
  attribution: 'Terrain: Mapzen / AWS Terrain Tiles',
};

/** Basemap attribution is supplied by the OpenFreeMap style itself; kept here for the footer. */
// TODO confirm
export const BASEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
