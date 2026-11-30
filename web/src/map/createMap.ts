import { Map as MapLibreMap, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAP_STYLE_URL, DEM } from '../config/sources';
import { prefersReducedMotion } from '../lib/motion';

export interface AtlasMap {
  readonly map: MapLibreMap;
  /** Fit [west, south, east, north]; jumps (no animation) under reduced motion. */
  fitBounds(bounds: [number, number, number, number]): void;
  destroy(): void;
}

export function createMap(container: string | HTMLElement): AtlasMap {
  const reduced = prefersReducedMotion();
  const map = new MapLibreMap({
    container,
    style: BASEMAP_STYLE_URL,
    center: [6.5, 45.4],
    zoom: 3,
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
    fitBounds(bounds) {
      const options = { padding: 48, maxZoom: 9 };
      if (reduced || prefersReducedMotion()) map.fitBounds(bounds, { ...options, animate: false });
      else map.fitBounds(bounds, { ...options, duration: 900 });
    },
    destroy() {
      map.remove();
    },
  };
}
