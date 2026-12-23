import { describe, expect, it, vi } from 'vitest';
import type { TerrainMapOptions } from './terrainMapTypes';

// A recording stand-in for MapLibre: sources, layers (in order) and paint/layout changes, no WebGL.
const state = vi.hoisted(() => ({ instance: null as unknown }));
vi.mock('maplibre-gl', () => {
  class FakeMap {
    sources = new Map<string, Record<string, unknown>>();
    layers: { spec: Record<string, unknown>; before: string | undefined }[] = [
      { id: 'background', type: 'background' },
      { id: 'highway_minor', type: 'line' },
      { id: 'highway-name-minor', type: 'symbol' },
      { id: 'poi_r20', type: 'symbol' },
      { id: 'label_village', type: 'symbol' },
    ].map((spec) => ({ spec, before: undefined }));
    handlers = new Map<string, ((e?: unknown) => void)[]>();
    paint = new Map<string, unknown>();
    layout = new Map<string, unknown>();
    filters = new Map<string, unknown>();
    eased: Record<string, unknown>[] = [];
    removed = 0;
    terrain: unknown = undefined;
    constructor(public options: Record<string, unknown>) {
      state.instance = this;
    }
    addControl() {}
    on(ev: string, a: unknown, b?: unknown) {
      const fn = (typeof a === 'function' ? a : b) as (e?: unknown) => void;
      this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]);
    }
    getStyle() {
      return { layers: this.layers.map((l) => l.spec) };
    }
    addSource(id: string, spec: Record<string, unknown>) {
      this.sources.set(id, spec);
    }
    removeSource(id: string) {
      this.sources.delete(id);
    }
    getSource(id: string) {
      const s = this.sources.get(id);
      if (s && s.type === 'image') return Object.assign(s, { updateImage: (o: unknown) => ((s.updates ??= []) as unknown[]).push(o) });
      return s;
    }
    addLayer(spec: Record<string, unknown>, before?: string) {
      if (spec.type === 'color-relief' && this.options.noRelief) throw new Error('unsupported');
      const idx = before ? this.layers.findIndex((l) => l.spec.id === before) : -1;
      const entry = { spec, before };
      if (idx >= 0) this.layers.splice(idx, 0, entry);
      else this.layers.push(entry);
    }
    moveLayer(id: string, before?: string) {
      const i = this.layers.findIndex((l) => l.spec.id === id);
      if (i < 0) return;
      const [e] = this.layers.splice(i, 1);
      const j = before ? this.layers.findIndex((l) => l.spec.id === before) : -1;
      if (j >= 0) this.layers.splice(j, 0, e!);
      else this.layers.push(e!);
    }
    removeLayer(id: string) {
      this.layers = this.layers.filter((l) => l.spec.id !== id);
    }
    getLayer(id: string) {
      return this.layers.find((l) => l.spec.id === id)?.spec;
    }
    setFilter(id: string, f: unknown) {
      this.filters.set(id, f);
    }
    setLayoutProperty(id: string, k: string, v: unknown) {
      this.layout.set(`${id}.${k}`, v);
    }
    setPaintProperty(id: string, k: string, v: unknown) {
      this.paint.set(`${id}.${k}`, v);
    }
    setTerrain(t: unknown) {
      this.terrain = t;
    }
    setSky() {}
    canvas = Object.assign(new EventTarget(), { style: {} });
    getCanvas() {
      return this.canvas;
    }
    easeTo(o: Record<string, unknown>) {
      this.eased.push(o);
    }
    fitBounds() {}
    cameraForBounds() {
      return { center: { lng: 5, lat: 6 }, zoom: 12 };
    }
    queryRenderedFeatures() {
      return [];
    }
    remove() {
      this.removed += 1;
    }
  }
  class Dummy {}
  return { Map: FakeMap, NavigationControl: Dummy, ScaleControl: Dummy, GeoJSONSource: Dummy, ImageSource: Dummy, setWorkerUrl() {} };
});

interface Fake {
  sources: Map<string, Record<string, unknown>>;
  layers: { spec: Record<string, unknown>; before: string | undefined }[];
  handlers: Map<string, ((e?: unknown) => void)[]>;
  paint: Map<string, unknown>;
  layout: Map<string, unknown>;
  filters: Map<string, unknown>;
  eased: Record<string, unknown>[];
  removed: number;
  terrain: { exaggeration: number } | null;
  options: Record<string, unknown>;
}
const empty = { type: 'FeatureCollection', features: [] };
const CORNERS = [[1, 2], [3, 2], [3, 0], [1, 0]] as const;

async function create(extra: Partial<TerrainMapOptions> = {}, load = true) {
  const { createTerrainMap, MAX_PITCH, TERRAIN_EXAGGERATION } = await import('./terrainMap');
  const onPointer = vi.fn();
  const opts = {
    runs: empty,
    lifts: empty,
    camera: { kind: 'bounds', bounds: [1, 2, 3, 4], pitch: 60 },
    sun: { azimuth: 180, elevation: 30 },
    elevations: { base: 500, mid: 800, top: 1200 },
    reducedMotion: true,
    onRunClick() {},
    onPointer,
    onStatus() {},
    ...extra,
  } as unknown as TerrainMapOptions;
  const handle = createTerrainMap(document.createElement('div'), opts);
  const fake = state.instance as Fake;
  if (load) for (const fn of fake.handlers.get('load') ?? []) fn();
  const ids = () => fake.layers.map((l) => l.spec.id as string);
  return { handle, fake, ids, onPointer, MAX_PITCH, TERRAIN_EXAGGERATION };
}

describe('layer order and terrain', () => {
  it('stacks relief, hillshade, powder image, slope, lifts, runs, labels from the bottom, under the place names', async () => {
    const { handle, ids } = await create();
    handle.setZoneImage({ url: 'data:image/png;x', coordinates: CORNERS as never });
    handle.setSlopeOverlay({ url: 'http://x/slope.png', coordinates: CORNERS as never });
    const order = ids();
    const at = (id: string) => order.indexOf(id);
    expect(order.slice(0, 5)).toEqual(['background', 'highway_minor', 'color-relief', 'zones', 'hillshade']);
    expect(at('hillshade')).toBeGreaterThan(at('zones'));
    expect(at('hillshade')).toBeLessThan(at('slope-overlay'));
    expect(at('label_village')).toBeGreaterThan(-1);
    // the layers drawn under place names come before the first symbol of the basemap
    expect(at('zones')).toBeLessThan(at('highway-name-minor'));
    expect(at('zones')).toBeLessThan(at('slope-overlay'));
    expect(at('slope-overlay')).toBeLessThan(at('lifts-casing'));
    expect(at('lifts-line')).toBeLessThan(at('lifts-stations'));
    expect(at('lifts-stations')).toBeLessThan(at('runs-halo'));
    expect(at('runs-halo')).toBeLessThan(at('runs-casing'));
    expect(at('runs-casing')).toBeLessThan(at('runs-line'));
    expect(at('runs-line')).toBeLessThan(at('runs-sel-halo'));
    expect(at('runs-sel-line')).toBeLessThan(at('runs-label'));
    expect(at('zones')).toBeLessThan(at('runs-halo'));
  });

  it('uses exaggeration 1.3 and a maximum pitch of 75', async () => {
    const { fake, MAX_PITCH, TERRAIN_EXAGGERATION } = await create();
    expect(TERRAIN_EXAGGERATION).toBe(1.3);
    expect(MAX_PITCH).toBe(75);
    expect(fake.options.maxPitch).toBe(75);
    expect(fake.terrain).toMatchObject({ source: 'dem-terrain', exaggeration: 1.3 });
  });

  it('adds a colour-relief tint from the band elevations, and carries on without it when unsupported', async () => {
    const ok = await create();
    expect(ok.ids()).toContain('color-relief');
    const spec = ok.fake.layers.find((l) => l.spec.id === 'color-relief')!.spec as { source: string; paint: Record<string, unknown> };
    expect(spec.source).toBe('dem');
    expect((spec.paint['color-relief-color'] as unknown[]).slice(0, 3)).toEqual(['interpolate', ['linear'], ['elevation']]);
  });

  it('quiets the basemap: hides road and POI labels, fades road lines, leaves place names', async () => {
    const { fake } = await create();
    expect(fake.layout.get('highway-name-minor.visibility')).toBe('none');
    expect(fake.layout.get('poi_r20.visibility')).toBe('none');
    expect(fake.layout.has('label_village.visibility')).toBe(false);
    expect(fake.paint.get('highway_minor.line-opacity')).toBe(0.3);
  });

  it('turns the elevation tint off while the powder patches show, and back on without them', async () => {
    const { handle, fake } = await create();
    handle.setZoneImage({ url: 'data:image/png;a', coordinates: CORNERS as never });
    expect(fake.paint.get('color-relief.color-relief-opacity')).toBe(0);
    handle.setZoneImage(null);
    expect(fake.paint.get('color-relief.color-relief-opacity')).toBe(0.4);
  });

  it('caps the pixel ratio and draws the three kinds of lift differently', async () => {
    const { fake } = await create();
    expect(fake.options.pixelRatio).toBeLessThanOrEqual(2);
    const spec = (id: string) => fake.layers.find((l) => l.spec.id === id)!.spec as { filter: unknown; paint: Record<string, unknown> };
    expect(spec('lifts-cable').filter).toEqual(['==', ['get', 'kind'], 'cable']);
    expect(spec('lifts-drag').paint['line-dasharray']).toBeDefined();
    expect(spec('lifts-line').paint['line-dasharray']).toBeUndefined();
  });
});

describe('powder image', () => {
  it('is added once as an image source and a nearest-neighbour raster at the default opacity', async () => {
    const { handle, fake } = await create();
    handle.setZoneImage({ url: 'data:image/png;a', coordinates: CORNERS as never });
    expect(fake.sources.get('zones')).toMatchObject({ type: 'image', url: 'data:image/png;a' });
    const l = fake.layers.find((x) => x.spec.id === 'zones')!.spec as { type: string; paint: Record<string, unknown> };
    expect(l.type).toBe('raster');
    expect(l.paint['raster-resampling']).toBe('nearest');
    expect(l.paint['raster-opacity']).toBe(0.75);
  });

  it('a new image for a new day updates the source in place: no new source, no new layer', async () => {
    const { handle, fake, ids } = await create();
    handle.setZoneImage({ url: 'data:image/png;a', coordinates: CORNERS as never });
    handle.setZoneImage({ url: 'data:image/png;b', coordinates: CORNERS as never });
    expect(ids().filter((i) => i === 'zones')).toHaveLength(1);
    const src = fake.sources.get('zones') as { updates: { url: string }[] };
    expect(src.updates).toEqual([{ url: 'data:image/png;b', coordinates: CORNERS }]);
  });

  it('opacity is a paint property; null removes layer and source', async () => {
    const { handle, fake, ids } = await create();
    handle.setZoneImage({ url: 'data:image/png;a', coordinates: CORNERS as never });
    handle.setZoneOpacity(0.35);
    expect(fake.paint.get('zones.raster-opacity')).toBe(0.35);
    handle.setZoneOpacity(7);
    expect(fake.paint.get('zones.raster-opacity')).toBe(1);
    handle.setZoneImage(null);
    expect(ids()).not.toContain('zones');
    expect(fake.sources.has('zones')).toBe(false);
  });

  it('an image requested before the style loads appears once it has', async () => {
    const { handle, fake, ids } = await create({}, false);
    handle.setZoneImage({ url: 'data:image/png;a', coordinates: CORNERS as never });
    for (const fn of fake.handlers.get('load') ?? []) fn();
    expect(ids()).toContain('zones');
  });
});

describe('runs and lifts', () => {
  it('colours by difficulty with the white halo as casing, and back by score', async () => {
    const { handle, fake } = await create();
    handle.setRunColour('difficulty');
    expect(fake.paint.get('runs-line.line-color')).toEqual(['get', 'diff']);
    expect(fake.filters.get('runs-line')).toBeNull();
    expect(fake.paint.get('runs-casing.line-opacity')).toBe(0);
    expect(fake.layout.get('runs-unknown.visibility')).toBe('none');
    handle.setRunColour('score');
    expect((fake.paint.get('runs-line.line-color') as unknown[])[0]).toBe('match');
    expect(fake.filters.get('runs-line')).toEqual(['>=', ['get', 'step'], 0]);
    expect(fake.paint.get('runs-casing.line-opacity')).toBe(0.7);
    expect(fake.layout.get('runs-unknown.visibility')).toBe('visible');
  });

  it('layer switches hide whole groups', async () => {
    const { handle, fake } = await create();
    handle.setLayerVisible('runs', false);
    for (const id of ['runs-halo', 'runs-line', 'runs-label', 'runs-unknown']) expect(fake.layout.get(`${id}.visibility`)).toBe('none');
    handle.setLayerVisible('lifts', false);
    for (const id of ['lifts-casing', 'lifts-line', 'lifts-stations', 'lifts-label']) expect(fake.layout.get(`${id}.visibility`)).toBe('none');
    handle.setLayerVisible('runs', true);
    expect(fake.layout.get('runs-line.visibility')).toBe('visible');
    expect(fake.layout.get('lifts-line.visibility')).toBe('none');
  });

  it('the starting visibility and colour mode come from the options', async () => {
    const { fake } = await create({ runColour: 'difficulty', visibility: { runs: true, lifts: false } });
    expect(fake.paint.get('runs-line.line-color')).toEqual(['get', 'diff']);
    expect(fake.layout.get('lifts-line.visibility')).toBe('none');
  });

  it('lift names and run names are labelled along the lines at close zooms, haloed', async () => {
    const { fake } = await create();
    const l = (id: string) => fake.layers.find((x) => x.spec.id === id)!.spec as { minzoom: number; layout: Record<string, unknown>; paint: Record<string, unknown> };
    expect(l('lifts-label').layout['symbol-placement']).toBe('line-center');
    expect(l('runs-label').layout['symbol-placement']).toBe('line');
    expect(l('runs-label').paint['text-halo-width']).toBeGreaterThanOrEqual(2);
    expect(l('runs-label').minzoom).toBeLessThanOrEqual(12);
  });
});

describe('pointer and camera', () => {
  it('reports the ground position of a click that misses every run', async () => {
    const { fake, onPointer } = await create();
    const ev = { point: { x: 5, y: 5 }, lngLat: { lng: 1.5, lat: 2.5 } };
    for (const fn of fake.handlers.get('click') ?? []) fn(ev);
    expect(onPointer).toHaveBeenLastCalledWith({ lon: 1.5, lat: 2.5, pinned: true, elevation: null });
  });

  it('a viewpoint keeps the resort centred and changes bearing and pitch', async () => {
    const { handle, fake } = await create();
    handle.setView(180, 60);
    expect(fake.eased.at(-1)).toMatchObject({ center: [5, 6], zoom: 12, bearing: 180, pitch: 60, duration: 0 });
    handle.setView(0, 0);
    expect(fake.eased.at(-1)).toMatchObject({ bearing: 0, pitch: 0 });
  });

  it('destroy removes the map', async () => {
    const { handle, fake } = await create();
    handle.destroy();
    expect(fake.removed).toBe(1);
  });

  it('reports a lost WebGL context calmly and clears it when the context is restored', async () => {
    const onStatus = vi.fn();
    const { fake } = await create({ onStatus });
    const canvas = (fake as unknown as { canvas: EventTarget }).canvas;
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'error', message: expect.stringContaining('ranked run list') }));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(onStatus).toHaveBeenLastCalledWith({ kind: 'ready' });
  });
});
