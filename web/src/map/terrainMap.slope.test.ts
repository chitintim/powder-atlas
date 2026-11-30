import { describe, expect, it, vi } from 'vitest';
import type { SlopeOverlaySpec } from '../lib/slopeOverlay';
import type { TerrainMapOptions } from './terrainMapTypes';

// A recording stand-in for MapLibre: sources and layers in order, no WebGL.
const state = vi.hoisted(() => ({ instance: null as unknown }));
vi.mock('maplibre-gl', () => {
  class FakeMap {
    sources = new Map<string, Record<string, unknown>>();
    layers: { spec: Record<string, unknown>; before: string | undefined }[] = [];
    handlers = new Map<string, () => void>();
    constructor() {
      state.instance = this;
    }
    addControl() {}
    on(ev: string, fn: () => void) {
      if (typeof fn === 'function' && !this.handlers.has(ev)) this.handlers.set(ev, fn);
    }
    getStyle() {
      return { layers: [{ id: 'label', type: 'symbol' }] };
    }
    addSource(id: string, spec: Record<string, unknown>) {
      this.sources.set(id, spec);
    }
    removeSource(id: string) {
      this.sources.delete(id);
    }
    getSource(id: string) {
      return this.sources.get(id);
    }
    addLayer(spec: Record<string, unknown>, before?: string) {
      this.layers.push({ spec, before });
    }
    removeLayer(id: string) {
      this.layers = this.layers.filter((l) => l.spec.id !== id);
    }
    getLayer(id: string) {
      return this.layers.find((l) => l.spec.id === id)?.spec;
    }
    filters = new Map<string, unknown>();
    setFilter(id: string, f: unknown) {
      this.filters.set(id, f);
    }
    moves: string[] = [];
    moveLayer(id: string) {
      this.moves.push(id);
    }
    setLayoutProperty() {}
    setPaintProperty() {}
    setTerrain() {}
    setSky() {}
    getCanvas() {
      return { style: {} };
    }
    remove() {}
  }
  class NavigationControl {}
  class ScaleControl {}
  class GeoJSONSource {}
  return { Map: FakeMap, NavigationControl, ScaleControl, GeoJSONSource, setWorkerUrl() {} };
});

interface Fake {
  sources: Map<string, Record<string, unknown>>;
  layers: { spec: Record<string, unknown>; before: string | undefined }[];
  handlers: Map<string, () => void>;
  filters: Map<string, unknown>;
}

const SPEC: SlopeOverlaySpec = { url: 'http://localhost/terrain/slope/kiroro.png', coordinates: [[1, 2], [3, 2], [3, 0], [1, 0]] };
const empty = { type: 'FeatureCollection', features: [] };

async function create(load = true) {
  const { createTerrainMap } = await import('./terrainMap');
  const opts = {
    runs: empty,
    lifts: empty,
    camera: { kind: 'center', center: [1, 1], zoom: 12, pitch: 60 },
    sun: { azimuth: 180, elevation: 30 },
    reducedMotion: true,
    onRunClick() {},
    onStatus() {},
  } as unknown as TerrainMapOptions;
  const handle = createTerrainMap(document.createElement('div'), opts);
  const fake = state.instance as Fake;
  if (load) fake.handlers.get('load')?.();
  return { handle, fake };
}

describe('slope layer on the terrain map', () => {
  it('adds an image source and a nearest-neighbour raster layer under the lines, and removes both', async () => {
    const { handle, fake } = await create();
    expect(fake.sources.has('slope')).toBe(false);
    handle.setSlopeOverlay(SPEC);
    expect(fake.sources.get('slope')).toEqual({ type: 'image', url: SPEC.url, coordinates: SPEC.coordinates });
    const l = fake.layers.find((x) => x.spec.id === 'slope-overlay');
    expect(l?.spec.type).toBe('raster');
    expect(l?.spec.paint).toMatchObject({ 'raster-opacity': 0.8, 'raster-resampling': 'nearest' });
    expect(l?.before).toBe('lifts-casing');
    handle.setSlopeOverlay(null);
    expect(fake.sources.has('slope')).toBe(false);
    expect(fake.layers.some((x) => x.spec.id === 'slope-overlay')).toBe(false);
  });

  it('switching on twice leaves one source and one layer', async () => {
    const { handle, fake } = await create();
    handle.setSlopeOverlay(SPEC);
    handle.setSlopeOverlay(SPEC);
    expect(fake.layers.filter((x) => x.spec.id === 'slope-overlay')).toHaveLength(1);
  });
});

describe('selection on the terrain map', () => {
  it('a run selected before the style loads is highlighted once it has', async () => {
    const { handle, fake } = await create(false);
    handle.setSelected('run-7');
    expect(fake.filters.size).toBe(0);
    fake.handlers.get('load')?.();
    for (const l of ['runs-sel-halo', 'runs-sel-casing', 'runs-sel-line']) expect(fake.filters.get(l)).toEqual(['==', ['get', 'id'], 'run-7']);
  });
  it('selecting after load updates the filter, null clears it', async () => {
    const { handle, fake } = await create();
    handle.setSelected('a');
    expect(fake.filters.get('runs-sel-line')).toEqual(['==', ['get', 'id'], 'a']);
    handle.setSelected(null);
    expect(fake.filters.get('runs-sel-line')).toEqual(['==', ['get', 'id'], '']);
  });
});
