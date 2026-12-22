import { describe, expect, it, vi } from 'vitest';
import type { TerrainMapOptions } from './terrainMapTypes';

const state = vi.hoisted(() => ({ instance: null as unknown }));
vi.mock('maplibre-gl', () => {
  class FakeMap {
    sources = new Map<string, Record<string, unknown>>();
    layers: Record<string, unknown>[] = [{ id: 'label_village', type: 'symbol' }];
    handlers = new Map<string, ((e?: unknown) => void)[]>();
    images = new Map<string, unknown>();
    terrain: { source: string } | null = null;
    constructor(public options: Record<string, unknown>) {
      state.instance = this;
    }
    addControl() {}
    on(ev: string, a: unknown, b?: unknown) {
      const fn = (typeof a === 'function' ? a : b) as (e?: unknown) => void;
      this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]);
    }
    getStyle() {
      return { layers: this.layers };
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
    addLayer(spec: Record<string, unknown>) {
      this.layers.push(spec);
    }
    removeLayer(id: string) {
      this.layers = this.layers.filter((l) => l.id !== id);
    }
    moveLayer() {}
    getLayer(id: string) {
      return this.layers.find((l) => l.id === id);
    }
    setFilter() {}
    setLayoutProperty() {}
    setPaintProperty() {}
    setTerrain(t: { source: string } | null) {
      this.terrain = t;
    }
    setSky() {}
    hasImage(id: string) {
      return this.images.has(id);
    }
    addImage(id: string, img: unknown) {
      this.images.set(id, img);
    }
    getCanvas() {
      return Object.assign(new EventTarget(), { style: {} });
    }
    remove() {}
  }
  class Dummy {}
  return { Map: FakeMap, NavigationControl: Dummy, ScaleControl: Dummy, GeoJSONSource: Dummy, ImageSource: Dummy, setWorkerUrl() {} };
});

interface Fake {
  sources: Map<string, Record<string, unknown>>;
  layers: Record<string, unknown>[];
  handlers: Map<string, ((e?: unknown) => void)[]>;
  images: Map<string, unknown>;
  terrain: { source: string } | null;
  options: Record<string, unknown>;
}
const empty = { type: 'FeatureCollection', features: [] };

async function create(onStatus = vi.fn()) {
  const { createTerrainMap } = await import('./terrainMap');
  createTerrainMap(document.createElement('div'), {
    runs: empty,
    lifts: empty,
    camera: { kind: 'bounds', bounds: [1, 2, 3, 4], pitch: 60 },
    sun: { azimuth: 180, elevation: 30 },
    elevations: { base: 500, mid: 800, top: 1200 },
    reducedMotion: true,
    onRunClick() {},
    onStatus,
  } as unknown as TerrainMapOptions);
  const fake = state.instance as Fake;
  const fire = (ev: string, e?: unknown) => fake.handlers.get(ev)?.forEach((fn) => fn(e));
  return { fake, fire, onStatus };
}

describe('elevation sources and warnings', () => {
  it('3D terrain reads its own copy of the tiles: no source serves both terrain and shading', async () => {
    const { fake, fire } = await create();
    fire('load');
    expect(fake.sources.get('dem')?.type).toBe('raster-dem');
    expect(fake.sources.get('dem-terrain')?.type).toBe('raster-dem');
    expect(fake.sources.get('dem-terrain')?.tiles).toEqual(fake.sources.get('dem')?.tiles);
    expect(fake.terrain?.source).toBe('dem-terrain');
    for (const l of fake.layers.filter((x) => x.type === 'hillshade' || x.type === 'color-relief')) expect(l.source).toBe('dem');
  });

  it('three tile errors from the terrain copy switch both copies to the backup once', async () => {
    const { fake, fire, onStatus } = await create();
    fire('load');
    for (let i = 0; i < 3; i++) fire('error', { sourceId: 'dem-terrain' });
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ kind: 'dem-fallback' }));
    expect(fake.terrain?.source).toBe('dem-terrain');
    expect(fake.sources.get('dem')?.tiles).toEqual(fake.sources.get('dem-terrain')?.tiles);
  });

  it('gives the basemap\'s missing pattern image an empty one, once, so MapLibre has nothing to warn about', async () => {
    const { fake, fire } = await create();
    fire('styleimagemissing', { id: 'wood-pattern' });
    fire('styleimagemissing', { id: 'wood-pattern' });
    expect(fake.images.size).toBe(1);
    expect(fake.images.get('wood-pattern')).toMatchObject({ width: 1, height: 1 });
  });

  it('shows the gesture hint in plain words and keeps one-finger page scrolling', async () => {
    const { fake } = await create();
    expect(fake.options.cooperativeGestures).toBe(true);
    expect(fake.options.locale).toMatchObject({ 'CooperativeGesturesHandler.MobileHelp': 'Use two fingers to move the map' });
  });
});
