/** What must sit with the 3D map: what the colours are, the slope key, the ground-snow warning and the full-screen safety line. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResortFile, SlopeIndex, ZoneIndex } from '../data/types';
import type { CreateTerrainMap, TerrainMapHandle, TerrainMapOptions } from '../map/terrainMapTypes';
import { reloadPrefs } from '../lib/prefs';
import { createDemFailover } from '../lib/demFailover';
import { DEM, DEM_FALLBACK } from '../config/sources';
import { MAP_WHAT } from '../lib/cartography';
import { PATCH_NOTE } from '../lib/mapReadout';
import { TOUR_NOTE, tourStops } from '../lib/mapTour';
import { SLOPE_LEGEND_TITLE, SLOPE_NOTE } from '../lib/slopeOverlay';
import { sampleResort, sampleTerrain, sampleTerrainIndex } from '../testing/sampleFixtures';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { BULLETIN_LINK_LABEL, createTerrainSection, FULLSCREEN_SAFETY_LINE, NO_BULLETIN_LINE } from './terrainSection';

const CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [[140.97, 43.08], [141.04, 43.08], [141.04, 43.04], [140.97, 43.04]];
const ZONES: ZoneIndex = { resorts: { kiroro: { png: 'zones/kiroro.png', width: 40, height: 10, corners: CORNERS, band_thresholds_m: { base_mid: 700, mid_top: 1000 }, ground_resolution_m: 14 } } };
const SLOPE: SlopeIndex = { schema_version: 1, attribution: {}, resorts: { kiroro: { png: 'slope/kiroro.png', corners: CORNERS, ground_resolution_m: 14, dem_source: 'x', classes: [{ min_deg: 30, max_deg: null, color: '#c0a0f6', alpha: 0.7 }], share_by_class: {} } } };
// Four blocks: upper north, upper east, mid south and lower west.
const PIXELS = new Uint8ClampedArray(Array.from({ length: 400 }, (_, i) => [17, 19, 13, 7][Math.floor((i % 40) / 10)] as number).flatMap((code) => [code, 0, 0, 255]));

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

/** The sample resort, with less snow on the ground at every height than the powder modelled. */
function thinGround(): ResortFile {
  const file = structuredClone(sampleResort('kiroro')) as ResortFile;
  const day = file.days[0] as ResortFile['days'][number];
  for (const b of day.bands_summary) Object.assign(b, { ground_depth_cm: 1, ground_depth_source: 'model cell' });
  for (const c of day.cells) Object.assign(c, { powder_depth_cm: 30 });
  return file;
}

async function open(opts: { file?: ResortFile; officialUrl?: string | null; slope?: boolean } = {}) {
  document.body.innerHTML = '';
  if (opts.slope) localStorage.setItem('powder-atlas.map-layers.v1', JSON.stringify({ slope: true }));
  Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true, writable: true });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { value: () => Promise.resolve(), configurable: true, writable: true });
  const file = opts.file ?? (sampleResort('kiroro') as ResortFile);
  const day = file.days[0] as ResortFile['days'][number];
  let options!: TerrainMapOptions;
  const handle = { getCamera: () => ({ center: [0, 0], zoom: 13, bearing: 0, pitch: 50 }), setCamera: vi.fn(), stopCamera: vi.fn(), setMarker: vi.fn(), setRuns: vi.fn(), setSelected: vi.fn(), focusRun: vi.fn(), setSun: vi.fn(), setSlopeOverlay: vi.fn(), setZoneImage: vi.fn(), setZoneOpacity: vi.fn(), setRunColour: vi.fn(), setLayerVisible: vi.fn(), setView: vi.fn(), resetCamera: vi.fn(), destroy: vi.fn() } as unknown as TerrainMapHandle;
  const s = createTerrainSection(
    {
      resort: { id: 'kiroro', name: 'Kiroro', lat: 43.06, lon: 141, timezone: 'Asia/Tokyo', elevations: { base: 570, mid: 800, top: 1180 }, country: 'JP' },
      terrain: Promise.resolve(sampleTerrain('kiroro')),
      terrainIndex: Promise.resolve(sampleTerrainIndex()),
      slopeIndex: async () => SLOPE,
      zoneIndex: async () => ZONES,
      date: day.date,
      cells: day.cells,
      file,
      officialUrl: opts.officialUrl ?? null,
    },
    {
      webgl2: () => true,
      loadMap: async () => ({ createTerrainMap: ((_: HTMLElement, o: TerrainMapOptions) => ((options = o), handle)) as CreateTerrainMap }),
      loadZones: async () => (async () => ({ width: 40, height: 10, rgba: PIXELS, toUrl: () => 'data:,' })) as never,
      now: () => new Date(`${day.date}T01:00:00Z`),
      reducedMotion: () => false,
      autoLoad: () => false,
    },
  );
  document.body.append(s.el);
  await flush();
  (s.el.querySelector('button.show-3d') as HTMLElement).click();
  await flush();
  const q = <T extends HTMLElement>(sel: string) => s.el.querySelector(sel) as T;
  const tap = () => options.onPointer?.({ lon: 140.975, lat: 43.07, pinned: true, elevation: 1000 });
  return { s, q, tap, options: () => options, stage: q('.map-stage') };
}

const inView = (el: Element, stage: Element) => stage.contains(el) && !el.closest('details') && !el.closest('[hidden]');
const fullscreen = (stage: Element | null) => {
  Object.defineProperty(document, 'fullscreenElement', { value: stage, configurable: true });
  document.dispatchEvent(new Event('fullscreenchange'));
};

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});
afterEach(() => {
  for (const k of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) delete (document as unknown as Record<string, unknown>)[k];
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).requestFullscreen;
});

describe('with the map', () => {
  it('says what the colours are, directly under the map and outside every fold', async () => {
    const t = await open();
    const what = t.q('.map-what');
    expect(what.textContent).toBe(MAP_WHAT);
    expect(MAP_WHAT).toContain('3 height bands, 8 facings, from one weather-grid square, not slope by slope');
    expect(MAP_WHAT).toContain('avalanche conditions, closures or whether terrain is controlled');
    expect(inView(what, t.stage)).toBe(true);
    expect(t.q('.av-disclaimer-3d').textContent).toBe(STANDING_DISCLAIMER);
  });

  it('keeps the slope key and "Not a hazard rating" under the map whenever the layer is on', async () => {
    const t = await open({ slope: true });
    const key = t.q('.slope-panel');
    expect(inView(key, t.stage)).toBe(true);
    expect(key.textContent).toContain(SLOPE_LEGEND_TITLE);
    expect(key.textContent).toContain(SLOPE_NOTE);
    expect(key.compareDocumentPosition(t.q('.map-toolbar')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const box = t.q<HTMLInputElement>('input.slope-toggle');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(t.q('.map-more').contains(t.q('.slope-panel'))).toBe(true);
    expect(t.q('.map-safety-slope').hidden).toBe(true);
  });

  it('warns in the card and by the legend when less snow lies on the ground than the powder modelled', async () => {
    const t = await open({ file: thinGround() });
    const words = /Snow on the ground \(about 1\s?cm\) is lower than the modelled powder \(about 30\s?cm\), so the powder figure may be too high\./;
    t.tap();
    expect(t.q('.map-readout').textContent).toMatch(words);
    t.q('[data-map-view="depth"]').click();
    expect(t.q('.map-legend').textContent).toMatch(words);
    expect(t.q('.map-legend').textContent).not.toMatch(/snow depth/i);
  });

  it('every card says it is a patch and that off-piste terrain is not assessed; Escape closes it', async () => {
    const t = await open();
    t.tap();
    expect(t.q('.map-readout').textContent).toContain(PATCH_NOTE);
    expect(t.q('.map-readout').textContent).not.toContain('Snow on the ground (');
    t.stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(t.q('.map-readout').textContent).not.toContain(PATCH_NOTE);
  });

  it('pins a safety line with the official link in full screen only', async () => {
    const t = await open({ officialUrl: 'https://example.test/bulletin', slope: true });
    const safety = t.q('.map-safety');
    expect(safety.hidden).toBe(true);
    fullscreen(t.stage);
    expect(safety.parentElement).toBe(t.stage);
    expect(safety.hidden).toBe(false);
    expect(safety.textContent).toContain(FULLSCREEN_SAFETY_LINE);
    expect(safety.textContent).toContain(SLOPE_NOTE);
    expect(safety.querySelector('a')?.getAttribute('href')).toBe('https://example.test/bulletin');
    expect(safety.querySelector('a')?.textContent).toBe(BULLETIN_LINK_LABEL);
    fullscreen(null);
    expect(safety.hidden).toBe(true);
  });

  it('says in full screen when no official bulletin is listed', async () => {
    const t = await open();
    fullscreen(t.stage);
    expect(t.q('.map-safety').textContent).toBe(`${FULLSCREEN_SAFETY_LINE} ${NO_BULLETIN_LINE}${SLOPE_NOTE}`);
    expect(t.q('.map-safety a')).toBeNull();
  });

  it('leaves full screen before jumping to run details or the list', async () => {
    const t = await open();
    const exit = vi.fn(async () => undefined);
    Object.defineProperty(document, 'exitFullscreen', { value: exit, configurable: true, writable: true });
    t.options().onPointer?.({ lon: 140.975, lat: 43.07, pinned: true, runId: sampleTerrain('kiroro').runs.features[0]!.properties.id });
    fullscreen(t.stage);
    t.q('.map-to-run').click();
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe('new map words', () => {
  it('borrow no avalanche-forecast terms', () => {
    const cells = (sampleResort('kiroro').days[0] as ResortFile['days'][number]).cells;
    const captions = tourStops([{ band: 'top', aspect: 'N', share: 0.5, center: [141, 43], clear: 9, span: 9 }], cells, 14).map((s) => s.caption);
    for (const text of [MAP_WHAT, PATCH_NOTE, TOUR_NOTE, ...captions]) expect(text).not.toMatch(/\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i);
  });
});

describe('two map sources reading one set of tiles', () => {
  it('count a failing tile once', () => {
    const f = createDemFailover([DEM, DEM_FALLBACK], 'dem', () => 0);
    for (const url of ['a', 'a', 'b', 'b', 'b']) expect(f.onError('dem', 500, url)).toBeNull();
    expect(f.onError('dem', 500, 'c')).toBe(DEM_FALLBACK);
  });
});
