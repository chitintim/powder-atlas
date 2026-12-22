import { Map as MapLibreMap, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../styles/mapControls.css';
import { basemapStyleUrl, DEM } from '../config/sources';
import { prefersReducedMotion } from '../lib/motion';

export interface AtlasMap {
  readonly map: MapLibreMap;
  /** Fit [west, south, east, north]; jumps (no animation) under reduced motion. */
  fitBounds(bounds: [number, number, number, number], instant?: boolean): void;
  destroy(): void;
}

/** True when the visitor's browser asks for a dark colour scheme. */
export function prefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

// MapLibre 6 locates its worker relative to its own module URL, which Vite's
// dependency pre-bundling breaks; point it at the real file explicitly.
setWorkerUrl(new URL(workerUrl, document.baseURI).href);

export function createMap(container: string | HTMLElement): AtlasMap {
  const reduced = prefersReducedMotion();
  const map = new MapLibreMap({
    container,
    style: basemapStyleUrl(prefersDark()),
    center: [6.5, 45.4],
    zoom: 3,
    maxPitch: 80,
    // One finger scrolls the page; two move the map.
    cooperativeGestures: true,
    attributionControl: { compact: true },
  });

  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');

  map.on('load', () => {
    map.addSource('dem', {
      type: 'raster-dem',
      tiles: [...DEM.tiles],
      encoding: DEM.encoding,
      tileSize: DEM.tileSize,
      maxzoom: DEM.maxzoom,
      attribution: DEM.attribution,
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
    fitBounds(bounds, instant = false) {
      const options = { padding: 48, maxZoom: 9 };
      if (instant || reduced || prefersReducedMotion()) map.fitBounds(bounds, { ...options, animate: false });
      else map.fitBounds(bounds, { ...options, duration: 900 });
    },
    destroy() {
      map.remove();
    },
  };
}
