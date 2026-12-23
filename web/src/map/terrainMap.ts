/**
 * The 3D terrain map. Thin on purpose: MapLibre plumbing only. Every decision about
 * colours, filters and text lives in lib/terrainRuns.ts and lib/solar.ts, which are tested.
 *
 * Loaded lazily (dynamic import) after the visitor asks for the 3D view. It shares the
 * MapLibre chunk with the home map.
 */
import { GeoJSONSource, ImageSource, Map as MapLibreMap, Marker, NavigationControl, ScaleControl } from 'maplibre-gl';
import { basemapStyleUrl, RUNS_ATTRIBUTION, type DemSource } from '../config/sources';
import { createDemFailover } from '../lib/demFailover';
import { getPrefs, subscribe as subscribePrefs } from '../lib/prefs';
import { basemapMute, liftStations, reliefStops } from '../lib/cartography';
import { ZONE_DEFAULT_OPACITY } from '../lib/zoneConstants';
import { SLOPE_LAYER_OPACITY, type SlopeOverlaySpec } from '../lib/slopeOverlay';
import { hillshadeLight, type SunPosition } from '../lib/solar';
import { stepColorExpression, UNKNOWN_COLOR } from '../lib/terrainRuns';
import { prefersDark } from './createMap';
import type { MapRunColour, MapStatus, TerrainMapHandle, TerrainMapOptions, ZoneImageSpec } from './terrainMapTypes';

type AddLayer = Parameters<MapLibreMap['addLayer']>[0];
const layer = (spec: unknown): AddLayer => spec as AddLayer;
type Expr = Parameters<MapLibreMap['setFilter']>[1];
const expr = (e: unknown): Expr => e as Expr;

export const TERRAIN_EXAGGERATION = 1.3;
/** The shading and colour tint read the 'dem' source; the 3D terrain reads its own copy of the same tiles, so MapLibre does not warn about one source doing both jobs. */
export const DEM_SOURCE = 'dem';
/** Names appear from the first view of every resort (the widest opens at about zoom 12). */
export const LABEL_MINZOOM = 11.5;
export const TERRAIN_SOURCE = 'dem-terrain';
/** Plain words for the gesture hint MapLibre shows when a finger or the wheel is used on the page instead of the map. */
export const GESTURE_HINTS: Record<string, string> = {
  'CooperativeGesturesHandler.WindowsHelp': 'Hold Ctrl and scroll to zoom the map',
  'CooperativeGesturesHandler.MacHelp': 'Hold ⌘ and scroll to zoom the map',
  'CooperativeGesturesHandler.MobileHelp': 'Use two fingers to move the map',
};
export const MAX_PITCH = 75;
/** On a phone a flatter limit: looking along the horizon asks for far more tiles than a small screen can show. */
export const MAX_PITCH_PHONE = 65;
export const MAX_PIXEL_RATIO = 2;
export const RELIEF_OPACITY = 0.4;
/** Neutral line colour for runs while the patches show something other than score. */
export const PLAIN_RUN_COLOUR = '#4a5568';
const FONT = ['Noto Sans Regular'];
const RUN_LAYERS = ['runs-line', 'runs-unknown'];
const SELECTED_LAYERS = ['runs-sel-halo', 'runs-sel-casing', 'runs-sel-line'];
const RUN_GROUP = ['runs-halo', 'runs-casing', 'runs-line', 'runs-unknown', 'runs-sel-halo', 'runs-sel-casing', 'runs-sel-line', 'runs-label'];
const LIFT_LINES = ['lifts-line', 'lifts-cable', 'lifts-drag'];
const LIFT_GROUP = ['lifts-casing', ...LIFT_LINES, 'lifts-stations', 'lifts-label'];
const WIDTH = (a: number, b: number, c: number) => ['interpolate', ['linear'], ['zoom'], 11, a, 14, b, 17, c];

/**
 * Shading from the sun. With the sun below the horizon there is no true direction, so the relief is lit evenly from the
 * north-west (the map-maker's habit) and more softly; the page says the sun is down. The shading sits over the powder
 * patches, so its highlights and shadows are part transparent: the patch colour stays readable.
 */
function hillshadePaint(sun: SunPosition): Record<string, unknown> {
  const light = sun.elevation > 0 ? hillshadeLight(sun) : { direction: 315, altitude: 45 };
  return {
    'hillshade-method': 'basic',
    'hillshade-illumination-anchor': 'map',
    'hillshade-illumination-direction': light.direction,
    'hillshade-illumination-altitude': Math.max(2, light.altitude),
    'hillshade-exaggeration': sun.elevation > 0 ? 0.6 : 0.4,
    'hillshade-highlight-color': 'rgba(255, 255, 255, 0.35)',
    'hillshade-shadow-color': 'rgba(12, 20, 40, 0.35)',
    'hillshade-accent-color': 'rgba(12, 20, 40, 0.3)',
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
    maxPitch: typeof matchMedia === 'function' && matchMedia('(max-width: 47.99rem)').matches ? MAX_PITCH_PHONE : MAX_PITCH,
    pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
    ...(opts.maxBounds ? { maxBounds: opts.maxBounds } : {}),
    // The page scrolls: on a phone one finger scrolls the page and two move the map.
    cooperativeGestures: true,
    locale: GESTURE_HINTS,
    attributionControl: { compact: true, customAttribution: RUNS_ATTRIBUTION },
    pitch: cam.pitch,
    ...(cam.kind === 'camera' ? { center: cam.center, zoom: cam.zoom, bearing: cam.bearing } : {}),
    ...(cam.kind === 'center' ? { center: cam.center, zoom: cam.zoom } : {}),
    ...(cam.kind === 'bounds' ? { bounds: cam.bounds, fitBoundsOptions: { padding: 40, pitch: cam.pitch } } : {}),
  });
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
  // The scale bar follows the visitor's length unit.
  const scaleUnit = () => (getPrefs().units.length === 'ft' ? 'imperial' : 'metric');
  const scale = new ScaleControl({ unit: scaleUnit() });
  map.addControl(scale, 'bottom-right');
  const stopUnits = subscribePrefs(() => scale.setUnit?.(scaleUnit()));
  if (import.meta.env.DEV) (window as unknown as { __paMap?: unknown }).__paMap = map;

  let loaded = false;
  let sun = opts.sun;
  let runs = opts.runs;
  let beforeId: string | undefined;
  let slope: SlopeOverlaySpec | null = null;
  let zone: ZoneImageSpec | null = null;
  let zoneOpacity = ZONE_DEFAULT_OPACITY;
  let runColour: MapRunColour = opts.runColour ?? 'score';
  let marker: Marker | null = null;
  const visible = { runs: opts.visibility?.runs ?? true, lifts: opts.visibility?.lifts ?? true };
  let selectedId: string | null = null;
  let destroyed = false;
  let errorTimer: ReturnType<typeof setTimeout> | null = null;

  const say = (s: MapStatus) => opts.onStatus(s);
  const move = (l: string, before: string | undefined) => {
    if (map.getLayer(l)) map.moveLayer(l, before);
  };

  /** Bottom to top: elevation tint, powder image, hillshade, slope angle, lifts, runs. The shading is over the patches so the shape of the mountain shows through them. */
  const firstOf = (...ids: string[]): string | undefined => ids.find((l) => map.getLayer(l)) ?? beforeId;

  function addRelief(): void {
    const stops = opts.elevations ? reliefStops(opts.elevations, dark) : null;
    if (!stops) return;
    try {
      map.addLayer(
        layer({
          id: 'color-relief',
          type: 'color-relief',
          source: DEM_SOURCE,
          paint: { 'color-relief-opacity': map.getLayer('zones') ? 0 : RELIEF_OPACITY, 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...stops.flat()] },
        }),
        firstOf('zones', 'hillshade', 'slope-overlay', 'lifts-casing'),
      );
    } catch {
      // A build without color-relief: the hillshade alone still shows the relief.
    }
  }

  function addHillshade(): void {
    map.addLayer(layer({ id: 'hillshade', type: 'hillshade', source: DEM_SOURCE, paint: hillshadePaint(sun) }), firstOf('slope-overlay', 'lifts-casing'));
  }

  /** Quiet the basemap under the 3D view: no road, shield, POI or airport labels; faded road lines. Place names and water stay. */
  function muteBasemap(): void {
    const { hide, fade } = basemapMute(map.getStyle().layers);
    for (const id of hide) map.setLayoutProperty(id, 'visibility', 'none');
    for (const id of fade) map.setPaintProperty(id, 'line-opacity', 0.3);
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

  /** The powder image: added once, then repainted in place with updateImage (no new source, no rebuild). */
  function syncZone(): void {
    if (!zone) {
      if (map.getLayer('zones')) map.removeLayer('zones');
      if (map.getSource('zones')) map.removeSource('zones');
      tintOpacity(RELIEF_OPACITY);
      return;
    }
    const existing = map.getSource('zones') as (ImageSource & { updateImage?: ImageSource['updateImage'] }) | undefined;
    if (existing && typeof existing.updateImage === 'function') {
      existing.updateImage({ url: zone.url, coordinates: zone.coordinates });
      return;
    }
    if (map.getLayer('zones')) map.removeLayer('zones');
    if (existing) map.removeSource('zones');
    map.addSource('zones', { type: 'image', url: zone.url, coordinates: zone.coordinates });
    map.addLayer(
      layer({ id: 'zones', type: 'raster', source: 'zones', paint: { 'raster-opacity': zoneOpacity, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }),
      firstOf('hillshade', 'slope-overlay', 'lifts-casing'),
    );
    // The elevation tint would wash the patches out: it is off while they show.
    move('color-relief', 'zones');
    tintOpacity(0);
  }

  function tintOpacity(value: number): void {
    if (map.getLayer('color-relief')) map.setPaintProperty('color-relief', 'color-relief-opacity', value);
  }

  /** Point the selection layers at `selectedId`. Safe to call only once the layers exist. */
  function applySelected(): void {
    for (const l of SELECTED_LAYERS) if (map.getLayer(l)) map.setFilter(l, expr(['==', ['get', 'id'], selectedId ?? '']));
  }

  function setVisibility(ids: readonly string[], on: boolean): void {
    for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  /** Runs by score (grey dashed for unknown) or by piste difficulty (one colour per run, white casing). */
  function applyRunColour(): void {
    const byScore = runColour === 'score';
    const colour = byScore ? stepColorExpression(dark) : runColour === 'plain' ? PLAIN_RUN_COLOUR : ['get', 'diff'];
    if (map.getLayer('runs-line')) {
      map.setFilter('runs-line', byScore ? expr(['>=', ['get', 'step'], 0]) : null);
      map.setPaintProperty('runs-line', 'line-color', colour as never);
    }
    if (map.getLayer('runs-sel-line')) map.setPaintProperty('runs-sel-line', 'line-color', colour as never);
    // The dark inner casing helps the palest score steps; in difficulty mode the white halo is the casing.
    // On the dark map the palest step is the best one, so the casing under it is solid.
    if (map.getLayer('runs-casing')) map.setPaintProperty('runs-casing', 'line-opacity', byScore ? (dark ? 1 : 0.7) : 0);
    setVisibility(['runs-unknown'], visible.runs && byScore);
  }

  function applyVisibility(): void {
    setVisibility(RUN_GROUP, visible.runs);
    setVisibility(LIFT_GROUP, visible.lifts);
    applyRunColour();
  }

  function setup(): void {
    beforeId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    muteBasemap();
    map.addSource(DEM_SOURCE, demSpec(failover.current));
    map.addSource(TERRAIN_SOURCE, demSpec(failover.current));
    addRelief();
    addHillshade();
    map.setTerrain({ source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
    map.setSky({
      'sky-color': dark ? '#0b1626' : '#8fbce6',
      'horizon-color': dark ? '#1c2a40' : '#e7f0f8',
      'fog-color': dark ? '#1c2a40' : '#eef3f8',
      'sky-horizon-blend': 0.5,
      'horizon-fog-blend': 0.5,
      'fog-ground-blend': 0.5,
    });

    map.addSource('runs', { type: 'geojson', data: runs as never });
    map.addSource('lifts', { type: 'geojson', data: opts.lifts as never });
    map.addSource('lift-stations', { type: 'geojson', data: liftStations(opts.lifts as never) as never });

    const round = { 'line-cap': 'round', 'line-join': 'round' };
    const known = ['>=', ['get', 'step'], 0];
    const unknown = ['<', ['get', 'step'], 0];
    const none = ['==', ['get', 'id'], ''];

    // Powder image first (added by syncZone, before the labels), then lifts, then runs on top.
    syncZone();

    // Lifts: a white casing and a solid dark line, a station dot at each end.
    map.addLayer(layer({ id: 'lifts-casing', type: 'line', source: 'lifts', layout: round, paint: { 'line-color': '#ffffff', 'line-opacity': 0.85, 'line-width': WIDTH(4.2, 6, 8.4) } }));
    // Three kinds, told apart by shape and weight, not colour: cabins thick, chairs thin, drags dashed.
    const kind = ['get', 'kind'];
    map.addLayer(layer({ id: 'lifts-line', type: 'line', source: 'lifts', filter: ['match', kind, ['cable', 'drag'], false, true], layout: round, paint: { 'line-color': '#141b26', 'line-width': WIDTH(1, 1.6, 2.4) } }));
    map.addLayer(layer({ id: 'lifts-cable', type: 'line', source: 'lifts', filter: ['==', kind, 'cable'], layout: round, paint: { 'line-color': '#141b26', 'line-width': WIDTH(2.6, 3.8, 5.4) } }));
    map.addLayer(layer({ id: 'lifts-drag', type: 'line', source: 'lifts', filter: ['==', kind, 'drag'], paint: { 'line-color': '#141b26', 'line-width': WIDTH(1.2, 2, 3), 'line-dasharray': [1.5, 1.5] } }));
    map.addLayer(
      layer({
        id: 'lifts-stations',
        type: 'circle',
        source: 'lift-stations',
        paint: { 'circle-color': '#141b26', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2, 14, 3.5, 17, 5.5] },
      }),
    );

    // Runs: a white halo so every line reads over the powder image, a dark inner casing for the palest score steps, then the colour.
    map.addLayer(layer({ id: 'runs-halo', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#ffffff', 'line-opacity': 0.92, 'line-width': WIDTH(4, 7.6, 12.6) } }));
    map.addLayer(layer({ id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#0b1626', 'line-opacity': 0.7, 'line-width': WIDTH(3.2, 6.2, 11) } }));
    map.addLayer(layer({ id: 'runs-line', type: 'line', source: 'runs', filter: known, layout: round, paint: { 'line-color': stepColorExpression(dark), 'line-width': WIDTH(1.6, 4, 7.5) } }));
    // Unknown aspect: grey and dashed, so the difference does not rely on colour alone.
    map.addLayer(layer({ id: 'runs-unknown', type: 'line', source: 'runs', filter: unknown, paint: { 'line-color': UNKNOWN_COLOR, 'line-width': WIDTH(1.4, 3.2, 6), 'line-dasharray': [2, 1.4] } }));

    map.addLayer(layer({ id: 'runs-sel-halo', type: 'line', source: 'runs', filter: none, layout: round, paint: { 'line-color': '#ffffff', 'line-width': WIDTH(8, 12, 18) } }));
    map.addLayer(layer({ id: 'runs-sel-casing', type: 'line', source: 'runs', filter: none, layout: round, paint: { 'line-color': '#0b1626', 'line-width': WIDTH(5, 8.5, 13) } }));
    map.addLayer(layer({ id: 'runs-sel-line', type: 'line', source: 'runs', filter: none, layout: round, paint: { 'line-color': stepColorExpression(dark), 'line-width': WIDTH(2.4, 5.4, 9) } }));

    const textPaint = { 'text-color': '#141b26', 'text-halo-color': '#ffffff', 'text-halo-width': 2 };
    map.addLayer(
      layer({
        id: 'lifts-label',
        type: 'symbol',
        source: 'lifts',
        minzoom: LABEL_MINZOOM,
        filter: ['!=', ['get', 'name'], ''],
        // One name per lift, at its middle: names repeated along a line mostly fail to fit on the slope.
        layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-max-angle': 60 },
        paint: textPaint,
      }),
    );
    map.addLayer(
      layer({
        id: 'runs-label',
        type: 'symbol',
        source: 'runs',
        minzoom: LABEL_MINZOOM,
        filter: ['!=', ['get', 'name'], ''],
        // Longer runs first; MapLibre drops a name that would overlap another.
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 11.5, 14, 12.5, 17, 15], 'symbol-spacing': 250, 'text-padding': 1, 'text-max-angle': 60, 'symbol-sort-key': ['-', 0, ['get', 'len']] },
        paint: textPaint,
      }),
    );

    syncSlope();
    applyVisibility();
    // A run picked before the style finished loading.
    applySelected();

    map.on('click', (e) => {
      const pad = 9;
      const box: [[number, number], [number, number]] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const hit = (ids: readonly string[], on: boolean) => {
        const layers = on ? ids.filter((l) => map.getLayer(l)) : [];
        return layers.length > 0 ? map.queryRenderedFeatures(box, { layers })[0]?.properties : undefined;
      };
      const runId = hit(RUN_LAYERS, visible.runs)?.id;
      // A lift and a run often cross under one fingertip: report both.
      const lift = hit(LIFT_LINES, visible.lifts);
      if (typeof runId === 'string' && runId) opts.onRunClick(runId);
      // The map gives the height as drawn, stretched: undo the stretch.
      const drawn = map.queryTerrainElevation?.(e.lngLat) ?? null;
      opts.onPointer?.({
        lon: e.lngLat.lng,
        lat: e.lngLat.lat,
        pinned: true,
        elevation: drawn === null ? null : drawn / TERRAIN_EXAGGERATION,
        ...(typeof runId === 'string' && runId ? { runId } : {}),
        ...(lift ? { lift: { name: String(lift.name ?? ''), aerialway: String(lift.aerialway ?? '') } } : {}),
      });
    });
    for (const l of [...RUN_LAYERS, ...LIFT_LINES]) {
      map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
    }
  }

  function switchDem(next: DemSource): void {
    try {
      map.setTerrain(null);
      if (map.getLayer('hillshade')) map.removeLayer('hillshade');
      if (map.getLayer('color-relief')) map.removeLayer('color-relief');
      if (map.getSource(DEM_SOURCE)) map.removeSource(DEM_SOURCE);
      if (map.getSource(TERRAIN_SOURCE)) map.removeSource(TERRAIN_SOURCE);
      map.addSource(DEM_SOURCE, demSpec(next));
      map.addSource(TERRAIN_SOURCE, demSpec(next));
      addRelief();
      addHillshade();
      map.setTerrain({ source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
      say({ kind: 'dem-fallback', message: 'The main terrain tiles did not load, so the map switched to a coarser backup (AWS Terrain Tiles, 30 m in most of the world). Slopes look smoother than they are.' });
    } catch {
      say({ kind: 'error', message: 'The terrain tiles could not be loaded. Runs are shown flat.' });
    }
  }

  // A lost graphics context blanks the canvas. Say so calmly; MapLibre rebuilds its GL resources itself on restore.
  const canvas = map.getCanvas() as Partial<HTMLCanvasElement>;
  canvas.addEventListener?.('webglcontextlost', (e: Event) => {
    e.preventDefault();
    if (!destroyed) say({ kind: 'error', message: 'The 3D map stopped because the graphics were reset. It should come back by itself. The ranked run list below still works.' });
  });
  canvas.addEventListener?.('webglcontextrestored', () => {
    if (!destroyed && loaded) say({ kind: 'ready' });
  });

  // The basemap style names a fill pattern ("wood-pattern") that its sprite does not contain. Give any such name an empty
  // image, which draws exactly what a missing one drew (nothing) and stops MapLibre warning about it.
  const supplyImage = (id: string | undefined) => {
    if (!id || map.hasImage(id)) return;
    map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
  };
  // MapLibre 6 takes the image only from a resolver; the event is what older versions offered.
  if (typeof map.setMissingStyleImageResolver === 'function') map.setMissingStyleImageResolver(supplyImage);
  else map.on('styleimagemissing', (e) => supplyImage((e as { id?: string }).id));

  // The basemap's road and shield labels go as soon as its style is read, before any tile is laid out with them.
  map.on('style.load', () => muteBasemap());

  map.on('load', () => {
    try {
      setup();
      loaded = true;
      opts.onBearing?.(map.getBearing());
      say({ kind: 'ready' });
    } catch {
      say({ kind: 'error', message: 'The 3D map could not be set up in this browser.' });
    }
  });

  map.on('rotate', () => opts.onBearing?.(map.getBearing()));

  map.on('error', (e) => {
    const sourceId = (e as { sourceId?: string }).sourceId;
    // Tile errors from either copy of the elevation tiles count towards the same fallback.
    // Both copies ask for the same tile, so it is counted once, by its address.
    const err = (e as { error?: { status?: number; url?: string } }).error;
    const next = failover.onError(sourceId === TERRAIN_SOURCE ? DEM_SOURCE : sourceId, err?.status, err?.url);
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

  const dur = () => (opts.reducedMotion ? { duration: 0 } : { duration: 900 });
  function fitOptions(extra: Record<string, unknown>) {
    return { ...extra, ...(opts.reducedMotion ? { animate: false } : { duration: 900 }) };
  }

  /** Centre and zoom of the opening view, so a viewpoint button looks at the same spot from another side. */
  function home(): { center: [number, number]; zoom: number } {
    if (cam.kind !== 'bounds') return { center: cam.center, zoom: cam.zoom };
    const c = map.cameraForBounds(cam.bounds, { padding: 40 });
    const center = c?.center as { lng: number; lat: number } | [number, number] | undefined;
    return {
      center: center ? (Array.isArray(center) ? center : [center.lng, center.lat]) : [(cam.bounds[0] + cam.bounds[2]) / 2, (cam.bounds[1] + cam.bounds[3]) / 2],
      zoom: c?.zoom ?? 13,
    };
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
    setZoneImage(spec) {
      zone = spec;
      if (loaded) syncZone();
    },
    setZoneOpacity(opacity) {
      zoneOpacity = Math.min(1, Math.max(0, opacity));
      if (loaded && map.getLayer('zones')) map.setPaintProperty('zones', 'raster-opacity', zoneOpacity);
    },
    setRunColour(mode) {
      runColour = mode;
      if (loaded) applyRunColour();
    },
    setLayerVisible(which, on) {
      visible[which] = on;
      if (loaded) applyVisibility();
    },
    setView(bearing, pitch, ms, center, zoom) {
      if (!loaded) return;
      map.easeTo({ ...home(), ...(center ? { center } : {}), ...(zoom === undefined ? {} : { zoom }), bearing, pitch, ...(opts.reducedMotion ? { duration: 0 } : { duration: ms ?? 900 }) });
    },
    getCamera() {
      if (!loaded) return null;
      const c = map.getCenter();
      return { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
    },
    viewCentre() {
      if (!loaded) return null;
      // With terrain on, unproject reads back the surface that was drawn at that pixel.
      const box = map.getContainer();
      const at = map.unproject([box.clientWidth / 2, box.clientHeight / 2]);
      return [at.lng, at.lat];
    },
    setCamera(camera) {
      if (loaded) map.easeTo({ ...camera, ...dur() });
    },
    stopCamera() {
      if (loaded) map.stop();
    },
    setMarker(point) {
      marker?.remove();
      marker = point ? new Marker({ color: '#141b26' }).setLngLat(point).addTo(map) : null;
    },
    resetCamera() {
      if (cam.kind === 'bounds') map.fitBounds(cam.bounds, fitOptions({ padding: 40, pitch: cam.pitch, bearing: 0 }));
      else if (cam.kind === 'camera') map.easeTo({ center: cam.center, zoom: cam.zoom, bearing: cam.bearing, pitch: cam.pitch, ...dur() });
      else map.easeTo({ center: cam.center, zoom: cam.zoom, pitch: cam.pitch, bearing: 0, ...dur() });
    },
    destroy() {
      destroyed = true;
      stopUnits();
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = null;
      if (import.meta.env.DEV) delete (window as unknown as { __paMap?: unknown }).__paMap;
      map.remove();
    },
  };
}
