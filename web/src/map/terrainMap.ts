/**
 * The 3D terrain map. Thin on purpose: MapLibre plumbing only. Every decision about
 * colours, filters and text lives in lib/terrainRuns.ts and lib/solar.ts, which are tested.
 *
 * Loaded lazily (dynamic import) after the visitor asks for the 3D view. It shares the
 * MapLibre chunk with the home map.
 */
import { GeoJSONSource, Map as MapLibreMap, NavigationControl, ScaleControl } from 'maplibre-gl';
import { basemapStyleUrl, RUNS_ATTRIBUTION, type DemSource } from '../config/sources';
import { createDemFailover } from '../lib/demFailover';
import { SLOPE_LAYER_OPACITY, type SlopeOverlaySpec } from '../lib/slopeOverlay';
import { hillshadeLight, type SunPosition } from '../lib/solar';
import { stepColorExpression, UNKNOWN_COLOR } from '../lib/terrainRuns';
import { prefersDark } from './createMap';
import type { MapStatus, TerrainMapHandle, TerrainMapOptions } from './terrainMapTypes';

type AddLayer = Parameters<MapLibreMap['addLayer']>[0];
const layer = (spec: unknown): AddLayer => spec as AddLayer;
type Expr = Parameters<MapLibreMap['setFilter']>[1];
const expr = (e: unknown): Expr => e as Expr;

const TERRAIN_EXAGGERATION = 1.2;
const FONT = ['Noto Sans Regular'];
const RUN_LAYERS = ['runs-line', 'runs-unknown'];
const SELECTED_LAYERS = ['runs-sel-halo', 'runs-sel-casing', 'runs-sel-line'];
const WIDTH = (a: number, b: number, c: number) => ['interpolate', ['linear'], ['zoom'], 11, a, 14, b, 17, c];

function hillshadePaint(sun: SunPosition): Record<string, unknown> {
  const light = hillshadeLight(sun);
  return {
    'hillshade-method': 'basic',
    'hillshade-illumination-anchor': 'map',
    'hillshade-illumination-direction': light.direction,
    'hillshade-illumination-altitude': Math.max(2, light.altitude),
    'hillshade-exaggeration': 0.45,
  };
}

function demSpec(d: DemSource) {
  return { type: 'raster-dem' as const, tiles: [...d.tiles], encoding: d.encoding, tileSize: d.tileSize, maxzoom: d.maxzoom, attribution: d.attribution };
}

export function createTerrainMap(container: HTMLElement, opts: TerrainMapOptions): TerrainMapHandle {
  const dark = prefersDark();
  const failover = createDemFailover();
  const cam = opts.camera;
  const map = new MapLibreMap({
    container,
    style: basemapStyleUrl(dark),
    maxPitch: 80,
    // The page scrolls: on a phone one finger scrolls the page and two move the map.
    cooperativeGestures: true,
    attributionControl: { compact: true, customAttribution: RUNS_ATTRIBUTION },
    pitch: cam.pitch,
    ...(cam.kind === 'camera' ? { center: cam.center, zoom: cam.zoom, bearing: cam.bearing } : {}),
    ...(cam.kind === 'center' ? { center: cam.center, zoom: cam.zoom } : {}),
    ...(cam.kind === 'bounds' ? { bounds: cam.bounds, fitBoundsOptions: { padding: 40, pitch: cam.pitch } } : {}),
  });
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

  let loaded = false;
  let sun = opts.sun;
  let runs = opts.runs;
  let beforeId: string | undefined;
  let slope: SlopeOverlaySpec | null = null;
  let selectedId: string | null = null;
  let destroyed = false;
  let errorTimer: ReturnType<typeof setTimeout> | null = null;

  const say = (s: MapStatus) => opts.onStatus(s);

  function addHillshade(): void {
    map.addLayer(layer({ id: 'hillshade', type: 'hillshade', source: 'dem', paint: hillshadePaint(sun) }), beforeId);
  }

  /** Add or remove the slope image so it matches `slope`. It sits under every line layer, on the terrain. */
  function syncSlope(): void {
    if (map.getLayer('slope-overlay')) map.removeLayer('slope-overlay');
    if (map.getSource('slope')) map.removeSource('slope');
    if (!slope) return;
    map.addSource('slope', { type: 'image', url: slope.url, coordinates: slope.coordinates });
    map.addLayer(
      layer({ id: 'slope-overlay', type: 'raster', source: 'slope', paint: { 'raster-opacity': SLOPE_LAYER_OPACITY, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }),
      map.getLayer('lifts-casing') ? 'lifts-casing' : beforeId,
    );
  }

  /** Point the selection layers at `selectedId`. Safe to call only once the layers exist. */
  function applySelected(): void {
    for (const l of SELECTED_LAYERS) if (map.getLayer(l)) map.setFilter(l, expr(['==', ['get', 'id'], selectedId ?? '']));
  }

  function setup(): void {
    beforeId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    map.addSource('dem', demSpec(failover.current));
    addHillshade();
    map.setTerrain({ source: 'dem', exaggeration: TERRAIN_EXAGGERATION });
    map.setSky({
      'sky-color': dark ? '#0b1626' : '#a9cdee',
      'horizon-color': dark ? '#1c2a40' : '#e7f0f8',
      'fog-color': dark ? '#1c2a40' : '#eef3f8',
      'sky-horizon-blend': 0.5,
      'horizon-fog-blend': 0.5,
      'fog-ground-blend': 0.5,
    });

    map.addSource('runs', { type: 'geojson', data: runs as never });
    map.addSource('lifts', { type: 'geojson', data: opts.lifts as never });

    const round = { 'line-cap': 'round', 'line-join': 'round' };
    const known = ['>=', ['get', 'step'], 0];
    const unknown = ['<', ['get', 'step'], 0];
    const none = ['==', ['get', 'id'], ''];

    // Lifts first, so runs draw over them. The pale casing keeps the dark dashes readable on a dark basemap.
    map.addLayer(layer({ id: 'lifts-casing', type: 'line', source: 'lifts', layout: round, paint: { 'line-color': '#ffffff', 'line-opacity': 0.75, 'line-width': WIDTH(2.2, 3.4, 5) } }));
    map.addLayer(layer({ id: 'lifts-line', type: 'line', source: 'lifts', paint: { 'line-color': '#141b26', 'line-width': WIDTH(0.8, 1.3, 2), 'line-dasharray': [3, 2] } }));

    // Runs: a dark casing under every line, so the palest score step still shows on a light map and the dark steps on a dark map.
    map.addLayer(layer({ id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#0b1626', 'line-opacity': 0.7, 'line-width': WIDTH(3.2, 6.2, 11) } }));
    map.addLayer(layer({ id: 'runs-line', type: 'line', source: 'runs', filter: known, layout: round, paint: { 'line-color': stepColorExpression(), 'line-width': WIDTH(1.6, 4, 7.5) } }));
    // Unknown aspect: grey and dashed, so the difference does not rely on colour alone.
    map.addLayer(layer({ id: 'runs-unknown', type: 'line', source: 'runs', filter: unknown, paint: { 'line-color': UNKNOWN_COLOR, 'line-width': WIDTH(1.4, 3.2, 6), 'line-dasharray': [2, 1.4] } }));

    map.addLayer(layer({ id: 'runs-sel-halo', type: 'line', source: 'runs', filter: none, layout: round, paint: { 'line-color': '#ffffff', 'line-width': WIDTH(8, 12, 18) } }));
    map.addLayer(layer({ id: 'runs-sel-casing', type: 'line', source: 'runs', filter: none, layout: round, paint: { 'line-color': '#0b1626', 'line-width': WIDTH(5, 8.5, 13) } }));
    map.addLayer(layer({ id: 'runs-sel-line', type: 'line', source: 'runs', filter: none, layout: round, paint: { 'line-color': stepColorExpression(), 'line-width': WIDTH(2.4, 5.4, 9) } }));

    const textPaint = { 'text-color': '#141b26', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 };
    map.addLayer(
      layer({
        id: 'lifts-label',
        type: 'symbol',
        source: 'lifts',
        minzoom: 14,
        filter: ['!=', ['get', 'name'], ''],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'text-letter-spacing': 0.04 },
        paint: textPaint,
      }),
    );
    map.addLayer(
      layer({
        id: 'runs-label',
        type: 'symbol',
        source: 'runs',
        minzoom: 14.5,
        filter: ['!=', ['get', 'name'], ''],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'symbol-spacing': 320 },
        paint: textPaint,
      }),
    );

    syncSlope();
    // A run picked before the style finished loading.
    applySelected();

    map.on('click', (e) => {
      const pad = 9;
      const hits = map.queryRenderedFeatures(
        [
          [e.point.x - pad, e.point.y - pad],
          [e.point.x + pad, e.point.y + pad],
        ],
        { layers: RUN_LAYERS },
      );
      const id = hits[0]?.properties?.id;
      if (typeof id === 'string' && id) opts.onRunClick(id);
    });
    for (const l of RUN_LAYERS) {
      map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
    }
  }

  function switchDem(next: DemSource): void {
    try {
      map.setTerrain(null);
      if (map.getLayer('hillshade')) map.removeLayer('hillshade');
      if (map.getSource('dem')) map.removeSource('dem');
      map.addSource('dem', demSpec(next));
      addHillshade();
      map.setTerrain({ source: 'dem', exaggeration: TERRAIN_EXAGGERATION });
      say({ kind: 'dem-fallback', message: 'The main terrain tiles did not load, so the map switched to a coarser backup (AWS Terrain Tiles, 30 m in most of the world). Slopes look smoother than they are.' });
    } catch {
      say({ kind: 'error', message: 'The terrain tiles could not be loaded. Runs are shown flat.' });
    }
  }

  map.on('load', () => {
    try {
      setup();
      loaded = true;
      say({ kind: 'ready' });
    } catch {
      say({ kind: 'error', message: 'The 3D map could not be set up in this browser.' });
    }
  });

  map.on('error', (e) => {
    const next = failover.onError((e as { sourceId?: string }).sourceId);
    if (next) {
      if (loaded) switchDem(next);
      return;
    }
    if (!loaded) {
      // A missing glyph or sprite also lands here, so wait before calling it fatal.
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = setTimeout(() => {
        errorTimer = null;
        if (!loaded && !destroyed) say({ kind: 'error', message: 'The map style could not be loaded. Check your connection.' });
      }, 8000);
    }
  });

  function fitOptions(extra: Record<string, unknown>) {
    return { ...extra, ...(opts.reducedMotion ? { animate: false } : { duration: 900 }) };
  }

  return {
    setRuns(next) {
      runs = next;
      (map.getSource('runs') as GeoJSONSource | undefined)?.setData(next as never);
    },
    setSelected(id) {
      selectedId = id;
      if (loaded) applySelected();
    },
    focusRun(bounds, bearing) {
      if (!loaded) return;
      map.fitBounds(bounds, fitOptions({ padding: 70, pitch: 60, maxZoom: 16, ...(bearing === null ? {} : { bearing }) }));
    },
    setSun(next) {
      sun = next;
      if (!loaded || !map.getLayer('hillshade')) return;
      const p = hillshadePaint(next);
      map.setPaintProperty('hillshade', 'hillshade-illumination-direction', p['hillshade-illumination-direction'] as number);
      map.setPaintProperty('hillshade', 'hillshade-illumination-altitude', p['hillshade-illumination-altitude'] as number);
    },
    setSlopeOverlay(spec) {
      slope = spec;
      if (loaded) syncSlope();
    },
    resetCamera() {
      if (cam.kind === 'bounds') map.fitBounds(cam.bounds, fitOptions({ padding: 40, pitch: cam.pitch, bearing: 0 }));
      else if (cam.kind === 'camera') map.easeTo({ center: cam.center, zoom: cam.zoom, bearing: cam.bearing, pitch: cam.pitch, ...(opts.reducedMotion ? { duration: 0 } : { duration: 900 }) });
      else map.easeTo({ center: cam.center, zoom: cam.zoom, pitch: cam.pitch, bearing: 0, ...(opts.reducedMotion ? { duration: 0 } : { duration: 900 }) });
    },
    destroy() {
      destroyed = true;
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = null;
      map.remove();
    },
  };
}
