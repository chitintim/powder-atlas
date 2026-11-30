import { Map as MapLibreMap, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAP_STYLE_URL, DEM } from '../config/sources';
import { prefersReducedMotion } from '../lib/motion';

export interface Region {
  readonly id: string;
  readonly label: string;
  readonly center: [number, number];
  readonly zoom: number;
}

export const REGIONS: readonly Region[] = [
  { id: 'japan', label: 'Northern Japan', center: [141.0, 43.0], zoom: 5.5 },
  { id: 'alps', label: 'French Alps', center: [6.5, 45.4], zoom: 7 },
];

export interface AtlasMap {
  readonly map: MapLibreMap;
  flyToRegion(id: string): void;
}

export function createMap(container: string | HTMLElement): AtlasMap {
  const reduced = prefersReducedMotion();
  const map = new MapLibreMap({
    container,
    style: BASEMAP_STYLE_URL,
    // Start on the Alps; flyToRegion switches between regions.
    center: [6.5, 45.4],
    zoom: 6,
    maxPitch: 80,
    attributionControl: { compact: true, customAttribution: DEM.attribution },
  });

  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');

  map.on('load', () => {
    map.addSource('dem', {
      type: 'raster-dem',
      tiles: [...DEM.tiles],
      encoding: DEM.encoding,
      tileSize: DEM.tileSize,
      maxzoom: DEM.maxzoom,
    });
    map.addLayer({
      id: 'hillshade',
      type: 'hillshade',
      source: 'dem',
      paint: { 'hillshade-exaggeration': 0.4 },
    });
    map.setTerrain({ source: 'dem', exaggeration: 1.2 });
  });

  return {
    map,
    flyToRegion(id) {
      const region = REGIONS.find((r) => r.id === id);
      if (!region) return;
      const target = { center: region.center, zoom: region.zoom };
      if (reduced || prefersReducedMotion()) map.jumpTo(target);
      else map.flyTo(target);
    },
  };
}
