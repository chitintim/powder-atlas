/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Cell, SlopeEntry, SlopeIndex, ZoneIndex } from '../data/types';
import type { CreateTerrainMap, TerrainMapHandle } from '../map/terrainMapTypes';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { sampleResort, sampleTerrain, sampleTerrainIndex } from '../testing/sampleFixtures';
import { createTerrainSection, FEWER_OPTIONS_LABEL, MORE_OPTIONS_LABEL, type TerrainSection } from './terrainSection';

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const kiroro = sampleResort('kiroro');
const RESORT = {
  id: 'kiroro',
  name: 'Kiroro',
  lat: kiroro.resort.lat,
  lon: kiroro.resort.lon,
  timezone: kiroro.resort.timezone,
  elevations: { base: kiroro.resort.elevation.base_m, mid: kiroro.resort.elevation.mid_m, top: kiroro.resort.elevation.top_m },
  country: 'JP',
};
const cells: Cell[] = (kiroro.days[0] as (typeof kiroro.days)[number]).cells;
const CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [[140.97, 43.08], [141.04, 43.08], [141.04, 43.04], [140.97, 43.04]];
const SLOPE: SlopeIndex = {
  schema_version: 1,
  attribution: {},
  resorts: { kiroro: { png: 'slope/kiroro.png', corners: CORNERS, ground_resolution_m: 14, dem_source: 'x', classes: [{ min_deg: 30, max_deg: null, color: '#c0a0f6', alpha: 0.7 }], share_by_class: {} } as SlopeEntry },
};
const ZONES: ZoneIndex = { resorts: { kiroro: { png: 'zones/kiroro.png', width: 4, height: 2, corners: CORNERS, band_thresholds_m: { base_mid: 700, mid_top: 1000 }, ground_resolution_m: 14 } } };

function handle(): TerrainMapHandle {
  return { setRuns: vi.fn(), setSelected: vi.fn(), focusRun: vi.fn(), setSun: vi.fn(), setSlopeOverlay: vi.fn(), setZoneImage: vi.fn(), setZoneOpacity: vi.fn(), setRunColour: vi.fn(), setLayerVisible: vi.fn(), setView: vi.fn(), resetCamera: vi.fn(), destroy: vi.fn() };
}

async function open(fullscreen: boolean): Promise<TerrainSection> {
  document.body.innerHTML = '';
  Object.defineProperty(document, 'fullscreenEnabled', { value: fullscreen, configurable: true, writable: true });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { value: () => Promise.resolve(), configurable: true, writable: true });
  const s = createTerrainSection(
    { resort: RESORT, terrain: Promise.resolve(sampleTerrain('kiroro')), terrainIndex: Promise.resolve(sampleTerrainIndex()), slopeIndex: async () => SLOPE, zoneIndex: async () => ZONES, date: '2026-11-30', cells },
    {
      webgl2: () => true,
      loadMap: async () => ({ createTerrainMap: (() => handle()) as unknown as CreateTerrainMap }),
      loadZones: async () => (async () => ({ width: 4, height: 2, rgba: new Uint8ClampedArray(32), toUrl: () => 'data:,' })) as never,
      now: () => new Date('2026-11-30T01:20:00Z'),
      reducedMotion: () => false,
      autoLoad: () => false,
    },
  );
  document.body.append(s.el);
  await flush();
  (s.el.querySelector('button.show-3d') as HTMLElement).click();
  await flush();
  return s;
}

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});
afterEach(() => {
  delete (document as unknown as Record<string, unknown>).fullscreenEnabled;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).requestFullscreen;
});

const toolbar = (s: TerrainSection) => s.el.querySelector('.map-toolbar') as HTMLElement;
const panel = (s: TerrainSection) => toolbar(s).querySelector('.map-more') as HTMLElement;
const controlsOutside = (s: TerrainSection) => [...toolbar(s).querySelectorAll('button, input, select')].filter((c) => !panel(s).contains(c));

describe('the 3D map toolbar on a phone', () => {
  it('shows at most four controls: colour, full screen, hide 3D, more options', async () => {
    const s = await open(true);
    const out = controlsOutside(s);
    expect(out).toHaveLength(4);
    expect(out.map((c) => c.tagName)).toEqual(['SELECT', 'BUTTON', 'BUTTON', 'BUTTON']);
    expect(out.some((c) => c.classList.contains('fullscreen-toggle'))).toBe(true);
    expect(out.some((c) => c.classList.contains('hide-3d'))).toBe(true);
    expect(out.some((c) => c.classList.contains('map-more-toggle'))).toBe(true);
  });

  it('has three without the Fullscreen API (most phones), never more than four', async () => {
    const s = await open(false);
    expect(controlsOutside(s)).toHaveLength(3);
  });

  it('puts layers, opacity, viewpoints and reset in the closed disclosure', async () => {
    const s = await open(true);
    const inside = [...panel(s).querySelectorAll('button, input, select')];
    for (const sel of ['.powder-toggle', '.slope-toggle', '.runs-toggle', '.lifts-toggle', '.zone-opacity', '[data-view="north"]', '[data-view="top"]', '[data-view="reset"]']) {
      expect(panel(s).querySelector(sel.replace(/^\.(powder|runs|lifts)-toggle$/, 'input.$1-toggle')) ?? panel(s).querySelector(sel), sel).not.toBeNull();
    }
    expect(inside.length).toBeGreaterThanOrEqual(10);
    expect(toolbar(s).querySelector('input.sun-range')).toBeNull();
  });

  it('the disclosure is a real toggle: aria-expanded, aria-controls, hidden, label', async () => {
    const s = await open(true);
    const btn = toolbar(s).querySelector('button.map-more-toggle') as HTMLButtonElement;
    expect(btn.textContent).toBe(MORE_OPTIONS_LABEL);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(panel(s).hidden).toBe(true);
    expect(btn.getAttribute('aria-controls')).toBe(panel(s).id);
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(panel(s).hidden).toBe(false);
    expect(btn.textContent).toBe(FEWER_OPTIONS_LABEL);
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(panel(s).hidden).toBe(true);
  });

  it('the sun slider exists once on the whole section, before and after the map opens', async () => {
    const s = await open(true);
    expect(s.el.querySelectorAll('input.sun-range')).toHaveLength(1);
    expect(s.el.querySelectorAll('output.sun-out')).toHaveLength(1);
  });

  it('says in plain words what the section is', async () => {
    const s = await open(true);
    expect(s.el.querySelector('#terrain-heading')?.textContent).toBe('Resort map');
  });
});

describe('lengths follow the units setting', () => {
  it('shows run lengths and heights in feet when asked, and repaints when the setting changes', async () => {
    const s = await open(true);
    (s.el.querySelector('button.run-pick') as HTMLElement).click();
    const text = () => (s.el.querySelector('.run-detail') as HTMLElement).textContent ?? '';
    expect(text()).toMatch(/\d\u00a0?m\b/);
    setPrefs({ units: { length: 'ft' } });
    expect(text()).toMatch(/\d\u00a0ft/);
    expect((s.el.querySelector('.map-about') as HTMLElement).textContent).toMatch(/about \d+\u00a0ft resolution/);
    s.destroy();
  });
});

describe('sizes declared in CSS', () => {
  const read = (n: string) => readFileSync(join(process.cwd(), 'src', 'styles', n), 'utf8');
  const map = read('powder-map.css');
  const terrain = read('terrain.css');
  const rule = (css: string, selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    if (at < 0) return '';
    return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  };

  it('every toolbar control is at least 44 px (--tap) on every screen, not only on touch', () => {
    expect(map).not.toContain('pointer: coarse');
    for (const sel of ['.map-btn', '.map-field select', '.map-toolbar .check']) expect(rule(map, sel), sel).toMatch(/min-height:\s*var\(--tap\)/);
    expect(rule(map, '.map-btn')).toMatch(/min-width:\s*var\(--tap\)/);
    expect(rule(map, ".map-field input[type='range']")).toMatch(/min-height:\s*var\(--tap\)/);
    expect(map).not.toMatch(/min-height:\s*var\(--sp-6\)/);
  });

  it('run buttons and filter checkboxes reach 44 px', () => {
    expect(rule(terrain, '.run-pick')).toMatch(/min-height:\s*var\(--tap\)/);
    expect(rule(terrain, '.run-pick')).toMatch(/min-width:\s*var\(--tap\)/);
    expect(rule(terrain, '.terrain-filters .check')).toMatch(/min-height:\s*var\(--tap\)/);
  });

  it('the closed disclosure panel is out of the layout', () => {
    expect(map).toMatch(/\.powder-map \[hidden\]\s*\{\s*display:\s*none\s*!important/);
  });
});
