import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cell, ImageCorners, TerrainFile, ZoneEntry, ZoneIndex } from '../data/types';
import { sampleResort, sampleTerrain, sampleTerrainIndex } from '../testing/sampleFixtures';
import type { CreateTerrainMap, LoadZoneRaster, TerrainMapHandle, TerrainMapOptions, ZoneRasterHandle } from '../map/terrainMapTypes';
import { scoreStep } from '../lib/scoreScale';
import { zoneCode } from '../lib/zones';
import { PREFS_KEY } from '../lib/mapPrefs';
import { EXIT_FULLSCREEN_LABEL, FULLSCREEN_LABEL, READOUT_HINT, UNCOLOURED_TEXT, ZONE_FAILED, ZONE_UNAVAILABLE, createTerrainSection, type TerrainDeps, type TerrainSection, type TerrainResortInfo } from './terrainSection';

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

const kiroro = sampleResort('kiroro');
const dayOf = (date: string): Cell[] => (kiroro.days.find((d) => d.date === date) as (typeof kiroro.days)[number]).cells;
const RESORT: TerrainResortInfo = {
  id: 'kiroro',
  name: 'Kiroro',
  lat: kiroro.resort.lat,
  lon: kiroro.resort.lon,
  timezone: kiroro.resort.timezone,
  elevations: { base: kiroro.resort.elevation.base_m, mid: kiroro.resort.elevation.mid_m, top: kiroro.resort.elevation.top_m },
  country: 'JP',
};

const CORNERS: ImageCorners = [[140.98, 43.08], [141.04, 43.08], [141.04, 43.04], [140.98, 43.04]];
const ENTRY: ZoneEntry = { png: 'zones/kiroro.png', width: 4, height: 2, corners: CORNERS, band_thresholds_m: { base_mid: 700, mid_top: 1000 }, ground_resolution_m: 14 };
const INDEX: ZoneIndex = { resorts: { kiroro: ENTRY } };

/** A 4 x 2 zone image: the left half is top-band north-east, the right half base-band west, one pixel unclassified. */
function fakeRaster(): ZoneRasterHandle & { toUrl: ReturnType<typeof vi.fn> } {
  const rgba = new Uint8ClampedArray(4 * 2 * 4);
  const put = (x: number, y: number, code: number) => rgba.set([code, 0, 0, 255], (y * 4 + x) * 4);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) put(x, y, x < 2 ? zoneCode('top', 'NE') : zoneCode('base', 'W'));
  rgba.set([0, 0, 0, 0], 3 * 4); // pixel (3, 0): unclassified
  const toUrl = vi.fn((coloured: Uint8ClampedArray) => `data:image/png;fake,${coloured.join('.')}`);
  return { width: 4, height: 2, rgba, toUrl };
}

interface Fake {
  handle: TerrainMapHandle & Record<string, ReturnType<typeof vi.fn>>;
  create: ReturnType<typeof vi.fn>;
  options(): TerrainMapOptions;
}
function fakeMap(): Fake {
  const handle = {
    getCamera: vi.fn(() => ({ center: [0, 0] as [number, number], zoom: 13, bearing: 10, pitch: 50 })), setCamera: vi.fn(), stopCamera: vi.fn(), setMarker: vi.fn(), setRuns: vi.fn(), setSelected: vi.fn(), focusRun: vi.fn(), setSun: vi.fn(), setSlopeOverlay: vi.fn(), setZoneImage: vi.fn(), setZoneOpacity: vi.fn(),
    setRunColour: vi.fn(), setLayerVisible: vi.fn(), setView: vi.fn(), resetCamera: vi.fn(), destroy: vi.fn(),
  } as unknown as Fake['handle'];
  let opts: TerrainMapOptions | null = null;
  const create = vi.fn((_el: HTMLElement, o: TerrainMapOptions) => {
    opts = o;
    return handle;
  });
  return { handle, create, options: () => opts as TerrainMapOptions };
}

interface Setup {
  s: TerrainSection;
  fake: Fake;
  raster: ReturnType<typeof fakeRaster>;
  loadZones: ReturnType<typeof vi.fn>;
  zoneIndex: ReturnType<typeof vi.fn>;
  onSelectCell: ReturnType<typeof vi.fn>;
  open(): Promise<void>;
}

async function setup(
  over: { zones?: ZoneIndex | null | 'reject'; loadFails?: boolean; deps?: Partial<TerrainDeps>; country?: string; terrain?: TerrainFile; date?: string; noSelect?: boolean } = {},
): Promise<Setup> {
  document.body.innerHTML = '';
  const fake = fakeMap();
  const raster = fakeRaster();
  const loadZones = vi.fn(async (...args: [string, number, number]) => {
    void args;
    if (over.loadFails) throw new Error('bad png');
    return raster;
  });
  const zoneIndex = vi.fn(async () => {
    if (over.zones === 'reject') throw new Error('network');
    return over.zones === undefined ? INDEX : over.zones;
  });
  const onSelectCell = vi.fn();
  const date = over.date ?? '2026-11-30';
  const s = createTerrainSection(
    {
      resort: { ...RESORT, country: over.country ?? 'JP' },
      terrain: Promise.resolve(over.terrain ?? sampleTerrain('kiroro')),
      terrainIndex: Promise.resolve(sampleTerrainIndex()),
      zoneIndex,
      ...(over.noSelect ? {} : { onSelectCell }),
      date,
      cells: dayOf(date),
    },
    {
      webgl2: () => true,
      loadMap: async () => ({ createTerrainMap: fake.create as unknown as CreateTerrainMap }),
      now: () => new Date('2026-11-30T01:20:00Z'),
      reducedMotion: () => false,
      loadZones: async () => loadZones as unknown as LoadZoneRaster,
      autoLoad: () => false,
      ...over.deps,
    },
  );
  document.body.append(s.el);
  await flush();
  return {
    s,
    fake,
    raster,
    loadZones,
    zoneIndex,
    onSelectCell,
    open: async () => {
      (s.el.querySelector('button.show-3d') as HTMLElement).click();
      await flush();
    },
  };
}

const q = <T extends Element>(s: TerrainSection, sel: string) => s.el.querySelector<T>(sel);
const toolbar = (s: TerrainSection) => q<HTMLElement>(s, '.map-toolbar') as HTMLElement;

/** The accessible name of a control, the way a screen reader would find it. */
function nameOf(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const id = el.getAttribute('id');
  const label = id ? el.ownerDocument.querySelector(`label[for="${id}"]`) : el.closest('label');
  if (label?.textContent) return label.textContent.trim();
  return (el.textContent ?? '').trim();
}

beforeEach(() => localStorage.clear());

describe('the map block and its toolbar', () => {
  it('opens as one stage holding the map, one toolbar and the legend, plus the explanation underneath', async () => {
    const t = await setup();
    await t.open();
    const stage = q<HTMLElement>(t.s, '.powder-map > .map-stage') as HTMLElement;
    expect(stage).not.toBeNull();
    expect(stage.querySelector(':scope > .map-scroll > .map-frame > .terrain-map')).not.toBeNull();
    expect(stage.querySelectorAll(':scope > .map-scroll > .map-below > .map-toolbar')).toHaveLength(1);
    expect(stage.querySelector('.map-legend')).not.toBeNull();
    const about = q<HTMLElement>(t.s, '.map-about') as HTMLElement;
    expect(about.textContent).toContain('What this map shows');
    expect(about.textContent).toContain('30° reference slope');
    expect(about.textContent).toContain('not a statement about avalanche conditions, closures or whether terrain is controlled');
    expect(about.textContent).toContain('Slopes gentler than 8 degrees');
    expect(about.textContent).toContain('about 14\u00a0m resolution');
    expect(q(t.s, '.terrain-map')?.getAttribute('aria-describedby')).toBe(about.id);
  });

  it('every control in the toolbar has an accessible name and is a real control', async () => {
    const t = await setup();
    await t.open();
    const controls = [...toolbar(t.s).querySelectorAll('button, input, select')];
    expect(controls.length).toBeGreaterThanOrEqual(11);
    for (const c of controls) {
      expect(['BUTTON', 'INPUT', 'SELECT']).toContain(c.tagName);
      expect(nameOf(c), c.outerHTML).not.toBe('');
    }
    const names = controls.map(nameOf);
    for (const n of ['Powder map', 'Runs', 'Lifts', 'Powder opacity', 'Colour runs by', 'View the resort from the north', 'View the resort from the east', 'View the resort from the south', 'View the resort from the west', 'View the resort from straight above', 'Reset the view', 'Hide 3D map', 'More map options']) {
      expect(names, n).toContain(n);
    }
    expect(toolbar(t.s).getAttribute('aria-label')).toBe('Map controls');
    // none of them is taken out of the tab order
    for (const c of controls) expect(c.getAttribute('tabindex')).toBeNull();
  });

  it('viewpoint buttons look at the resort from that side; Reset resets', async () => {
    const t = await setup();
    await t.open();
    const view = (id: string) => (toolbar(t.s).querySelector(`[data-view="${id}"]`) as HTMLElement).click();
    view('north');
    expect(t.fake.handle.setView).toHaveBeenLastCalledWith(180, 60);
    view('east');
    expect(t.fake.handle.setView).toHaveBeenLastCalledWith(270, 60);
    view('south');
    expect(t.fake.handle.setView).toHaveBeenLastCalledWith(0, 60);
    view('west');
    expect(t.fake.handle.setView).toHaveBeenLastCalledWith(90, 60);
    view('top');
    expect(t.fake.handle.setView).toHaveBeenLastCalledWith(0, 0);
    view('reset');
    expect(t.fake.handle.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('has one sun slider, directly under the map once it is open, and it moves the light on the map', async () => {
    const t = await setup({ date: '2026-12-02' });
    expect(t.s.el.querySelector('input.sun-range')?.closest('.sun-panel')).not.toBeNull();
    await t.open();
    const sliders = [...t.s.el.querySelectorAll<HTMLInputElement>('input.sun-range')];
    expect(sliders).toHaveLength(1);
    expect(sliders[0]?.closest('.map-time')).not.toBeNull();
    const bar = sliders[0] as HTMLInputElement;
    bar.value = '720';
    bar.dispatchEvent(new Event('input', { bubbles: true }));
    expect([...t.s.el.querySelectorAll('.sun-out')].map((o) => o.textContent)).toEqual(['12:00']);
    expect(((t.fake.handle.setSun as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as { elevation: number }).elevation).toBeGreaterThan(0);
  });

  it('opens by a press with focus on the map, and by scroll without taking focus', async () => {
    const pressed = await setup();
    await pressed.open();
    expect(document.activeElement).toBe(q(pressed.s, '.terrain-map'));
    let fire: () => void = () => {};
    const stop = vi.fn();
    const auto = await setup({ deps: { autoLoad: () => true, observe: (_el, cb) => ((fire = cb), stop) } });
    expect(auto.fake.create).not.toHaveBeenCalled();
    expect(auto.s.el.querySelector('button.show-3d')).not.toBeNull();
    fire();
    await flush();
    expect(auto.fake.create).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(q(auto.s, '.terrain-map'));
  });

  it('keeps the explicit button when auto-load is off (narrow screen or data saver)', async () => {
    const observe = vi.fn(() => () => undefined);
    const t = await setup({ deps: { autoLoad: () => false, observe } });
    expect(observe).not.toHaveBeenCalled();
    expect(t.s.el.querySelector('button.show-3d')?.textContent).toBe('Show 3D map');
    expect(t.fake.create).not.toHaveBeenCalled();
  });
});

describe('powder-map layer', () => {
  it('is fetched and drawn when the map is created, from the zone entry, and is on by default', async () => {
    const t = await setup();
    expect(t.zoneIndex).not.toHaveBeenCalled();
    expect(t.loadZones).not.toHaveBeenCalled();
    await t.open();
    expect(t.zoneIndex).toHaveBeenCalledTimes(1);
    expect(t.loadZones).toHaveBeenCalledTimes(1);
    expect(t.loadZones.mock.calls[0]?.slice(1)).toEqual([4, 2]);
    expect(String(t.loadZones.mock.calls[0]?.[0])).toMatch(/terrain\/zones\/kiroro\.png$/);
    expect(t.fake.handle.setZoneImage).toHaveBeenCalledTimes(1);
    expect(t.fake.handle.setZoneImage).toHaveBeenLastCalledWith({ url: expect.stringContaining('data:image/png;fake,'), coordinates: CORNERS });
    const box = q<HTMLInputElement>(t.s, 'input.powder-toggle') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect((box.closest('label') as HTMLElement).hidden).toBe(false);
    expect(q(t.s, '[data-zone-note]')).toBeNull();
  });

  it('colours each class with the score colour of its cell for the day', async () => {
    const t = await setup();
    await t.open();
    const px = t.raster.toUrl.mock.calls[0]?.[0] as Uint8ClampedArray;
    expect(px).toHaveLength(4 * 2 * 4);
    expect(px[3]).toBe(255); // classified pixel is opaque
    expect([...px.slice(12, 16)]).toEqual([0, 0, 0, 0]); // unclassified pixel stays transparent
    // left half and right half have different colours (different cells), and each half is uniform
    expect([...px.slice(0, 3)]).toEqual([...px.slice(4, 7)]);
    expect([...px.slice(0, 3)]).not.toEqual([...px.slice(8, 11)]);
  });

  it('a day change repaints exactly once and never fetches again; the colours change', async () => {
    const t = await setup();
    await t.open();
    const first = t.raster.toUrl.mock.results[0]?.value as string;
    const step = (cells: Cell[], b: Cell['band'], a: Cell['aspect']) => scoreStep((cells.find((c) => c.band === b && c.aspect === a) as Cell).score).id;
    const base = dayOf('2026-11-30');
    const other = kiroro.days.find((d) => step(d.cells, 'top', 'NE') !== step(base, 'top', 'NE') || step(d.cells, 'base', 'W') !== step(base, 'base', 'W'));
    expect(other, 'the sample has a day with different colours').toBeDefined();
    t.s.setDay((other as (typeof kiroro.days)[number]).cells, (other as (typeof kiroro.days)[number]).date);
    await flush();
    expect(t.raster.toUrl).toHaveBeenCalledTimes(2);
    expect(t.fake.handle.setZoneImage).toHaveBeenCalledTimes(2);
    expect(t.loadZones).toHaveBeenCalledTimes(1);
    expect(t.zoneIndex).toHaveBeenCalledTimes(1);
    expect(t.fake.create).toHaveBeenCalledTimes(1);
    expect(t.raster.toUrl.mock.results[1]?.value).not.toBe(first);
  });

  it('a missing zone file hides the toggle with a one-line note; everything else works', async () => {
    const t = await setup({ zones: null });
    await t.open();
    expect((q<HTMLInputElement>(t.s, 'input.powder-toggle')?.closest('label') as HTMLElement).hidden).toBe(true);
    expect((q(t.s, '.zone-opacity')?.closest('.map-group') as HTMLElement).hidden).toBe(true);
    expect(q(t.s, '[data-zone-note]')?.textContent).toBe(ZONE_UNAVAILABLE);
    expect(t.loadZones).not.toHaveBeenCalled();
    expect(t.fake.handle.setZoneImage).not.toHaveBeenCalled();
    // runs, toolbar, list and the rest are intact
    expect(q(t.s, '.runs-table')).not.toBeNull();
    expect(toolbar(t.s).querySelector('[data-view="north"]')).not.toBeNull();
    t.s.setDay(dayOf('2026-12-04'), '2026-12-04');
    expect(t.fake.handle.setRuns).toHaveBeenCalled();
    expect(t.fake.handle.setZoneImage).not.toHaveBeenCalled();
    expect(q(t.s, '.map-legend')?.textContent).not.toContain('No score for this patch');
  });

  it('a zone index that cannot be read, or no zone source at all, is treated the same way', async () => {
    const t = await setup({ zones: 'reject' });
    await t.open();
    expect(q(t.s, '[data-zone-note]')?.textContent).toBe(ZONE_UNAVAILABLE);
    const none = await setup({ zones: { resorts: {} } });
    await none.open();
    expect(q(none.s, '[data-zone-note]')?.textContent).toBe(ZONE_UNAVAILABLE);
  });

  it('a PNG that cannot be decoded hides the toggle and says so', async () => {
    const t = await setup({ loadFails: true });
    await t.open();
    expect(q(t.s, '[data-zone-note]')?.textContent).toBe(ZONE_FAILED);
    expect((q<HTMLInputElement>(t.s, 'input.powder-toggle')?.closest('label') as HTMLElement).hidden).toBe(true);
    expect(t.fake.handle.setZoneImage).not.toHaveBeenCalled();
  });

  it('switching it off removes the image and is remembered; switching on again repaints without fetching the file again', async () => {
    const t = await setup();
    await t.open();
    const box = q<HTMLInputElement>(t.s, 'input.powder-toggle') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(t.fake.handle.setZoneImage).toHaveBeenLastCalledWith(null);
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string).powder).toBe(false);
    expect(q(t.s, '.map-legend')?.textContent).not.toContain('No score for this patch');
    t.s.setDay(dayOf('2026-12-04'), '2026-12-04'); // off: no repaint
    expect(t.raster.toUrl).toHaveBeenCalledTimes(1);
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(t.loadZones).toHaveBeenCalledTimes(1);
    expect(t.raster.toUrl).toHaveBeenCalledTimes(2);
    expect(q(t.s, '.map-legend')?.textContent).toContain('No score for this patch');
  });

  it('with the layer remembered as off, the PNG is not fetched until it is switched on', async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ powder: false }));
    const t = await setup();
    await t.open();
    expect(t.loadZones).not.toHaveBeenCalled();
    expect(q<HTMLInputElement>(t.s, 'input.powder-toggle')?.checked).toBe(false);
    const box = q<HTMLInputElement>(t.s, 'input.powder-toggle') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(t.loadZones).toHaveBeenCalledTimes(1);
    expect(t.fake.handle.setZoneImage).toHaveBeenCalledTimes(1);
  });

  it('the opacity slider goes to the map', async () => {
    const t = await setup();
    await t.open();
    const op = q<HTMLInputElement>(t.s, 'input.zone-opacity') as HTMLInputElement;
    expect(op.value).toBe('0.75');
    op.value = '0.9';
    op.dispatchEvent(new Event('input', { bubbles: true }));
    expect(t.fake.handle.setZoneOpacity).toHaveBeenLastCalledWith(0.9);
  });
});

describe('reading a patch', () => {
  it('a tap gives the height, facing, score and modelled powder, a marker, and a link to the rose', async () => {
    const t = await setup();
    await t.open();
    const readout = q<HTMLElement>(t.s, '.map-readout') as HTMLElement;
    expect(readout.hidden).toBe(false);
    expect(readout.textContent).toContain(READOUT_HINT);
    expect(readout.querySelector('a[href="#where-heading"]')).not.toBeNull();
    expect(readout.querySelector('button')).toBeNull();
    // left half of the image (top band, north-east), inside the corners
    t.fake.options().onPointer?.({ lon: 140.99, lat: 43.07, pinned: true, elevation: 1043 });
    const cell = dayOf('2026-11-30').find((c) => c.band === 'top' && c.aspect === 'NE') as Cell;
    const main = () => q(t.s, '.map-readout-text')?.textContent ?? '';
    expect(main()).toMatch(new RegExp(`^Upper mountain, north-east facing, about 1,040\\u00a0m\\. Score ${cell.score}\\. `));
    expect(main()).toMatch(/modelled powder|Modelled powder/);
    expect(readout.textContent).toContain('not this exact spot. Off-piste terrain is not assessed.');
    expect(t.fake.handle.setMarker).toHaveBeenLastCalledWith([140.99, 43.07]);
    (q(t.s, '.map-to-rose') as HTMLElement).click();
    expect(t.onSelectCell).toHaveBeenCalledWith({ band: 'top', aspect: 'NE' });
    // right half
    t.fake.options().onPointer?.({ lon: 141.03, lat: 43.05, pinned: true, elevation: null });
    expect(main()).toMatch(/^Lower mountain, west facing\. Score \d+/);
    // uncoloured ground says why there is nothing to read
    t.fake.options().onPointer?.({ lon: 141.035, lat: 43.075, pinned: true, elevation: 500 });
    expect(main()).toBe(UNCOLOURED_TEXT);
    (q(t.s, '.map-card-close') as HTMLElement).click();
    expect(main()).toContain(READOUT_HINT);
    expect(t.fake.handle.setMarker).toHaveBeenLastCalledWith(null);
  });

  it('follows the day: the score in the card changes with setDay', async () => {
    const t = await setup();
    await t.open();
    t.fake.options().onPointer?.({ lon: 140.99, lat: 43.07, pinned: true });
    t.s.setDay(dayOf('2026-12-04'), '2026-12-04');
    const c = dayOf('2026-12-04').find((x) => x.band === 'top' && x.aspect === 'NE') as Cell;
    expect(q(t.s, '.map-readout-text')?.textContent).toContain(`Score ${c.score}`);
  });

  it('has no circle chart button when the page gave no way to select a cell', async () => {
    const t = await setup({ noSelect: true });
    await t.open();
    t.fake.options().onPointer?.({ lon: 140.99, lat: 43.07, pinned: true });
    expect(q(t.s, '.map-to-rose')).toBeNull();
  });

  it('names a tapped lift with its type and never says whether it is running', async () => {
    const t = await setup();
    await t.open();
    t.fake.options().onPointer?.({ lon: 100, lat: 10, pinned: true, lift: { name: 'Asari', aerialway: 'gondola' } });
    const card = q(t.s, '.map-readout') as HTMLElement;
    expect(card.textContent).toContain('Gondola: Asari');
    expect(card.textContent).not.toMatch(/\bopen\b|closed|running/i);
  });
});

describe('runs: colour mode, layers and legend', () => {
  it('colours by score by default, with a legend of the five steps', async () => {
    const t = await setup();
    await t.open();
    expect(t.fake.options().runColour).toBe('score');
    const legend = q(t.s, '.map-legend')?.textContent ?? '';
    for (const w of ['poor', 'fair', 'good', 'very good', 'exceptional']) expect(legend).toContain(w);
    expect(legend).toContain('Chairlift');
  });

  it('by difficulty in Japan: green, red, black, in words; remembered across reloads', async () => {
    const t = await setup({ country: 'JP' });
    await t.open();
    const select = q<HTMLSelectElement>(t.s, 'select.run-colour') as HTMLSelectElement;
    select.value = 'difficulty';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(t.fake.handle.setRunColour).toHaveBeenLastCalledWith('difficulty');
    const legend = q(t.s, '.map-legend')?.textContent ?? '';
    expect(legend).toContain('Green: ');
    expect(legend).toContain('Red: ');
    expect(legend).toContain('Black: ');
    expect(legend).not.toContain('Blue: ');
    expect(legend).toContain('intermediate');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string).runColour).toBe('difficulty');
    const again = await setup({ country: 'JP' });
    await again.open();
    expect(again.fake.options().runColour).toBe('difficulty');
    expect(q<HTMLSelectElement>(again.s, 'select.run-colour')?.value).toBe('difficulty');
  });

  it('by difficulty in France: green, blue, red, black', async () => {
    const t = await setup({ country: 'FR' });
    await t.open();
    const select = q<HTMLSelectElement>(t.s, 'select.run-colour') as HTMLSelectElement;
    select.value = 'difficulty';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const legend = q(t.s, '.map-legend')?.textContent ?? '';
    expect(legend).toMatch(/Blue: easy/);
    expect(legend).toContain('Red: intermediate');
    // the run features carry the piste colour for their difficulty
    const feats = t.fake.options().runs.features;
    const easy = feats.find((f) => /^#1565c0$/.test(f.properties.diff));
    expect(easy).toBeDefined();
  });

  it('runs and lifts switches go to the map, are remembered and change the legend', async () => {
    const t = await setup();
    await t.open();
    const runs = q<HTMLInputElement>(t.s, 'input.runs-toggle') as HTMLInputElement;
    runs.checked = false;
    runs.dispatchEvent(new Event('change', { bubbles: true }));
    expect(t.fake.handle.setLayerVisible).toHaveBeenLastCalledWith('runs', false);
    const lifts = q<HTMLInputElement>(t.s, 'input.lifts-toggle') as HTMLInputElement;
    lifts.checked = false;
    lifts.dispatchEvent(new Event('change', { bubbles: true }));
    expect(t.fake.handle.setLayerVisible).toHaveBeenLastCalledWith('lifts', false);
    const legend = q(t.s, '.map-legend')?.textContent ?? '';
    expect(legend).not.toMatch(/lift/i);
    expect(legend).not.toContain('grey dashed');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string)).toMatchObject({ runs: false, lifts: false });
    const again = await setup();
    await again.open();
    expect(again.fake.options().visibility).toEqual({ runs: false, lifts: false });
  });
});

describe('full screen', () => {
  const stubs: string[] = [];
  const define = (target: object, key: string, value: unknown) => {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
    stubs.push(key);
  };
  afterEach(() => {
    for (const k of stubs.splice(0)) {
      try {
        delete (document as unknown as Record<string, unknown>)[k];
        delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
      } catch {
        // ignore
      }
    }
  });

  it('is hidden when the browser has no Fullscreen API', async () => {
    define(document, 'fullscreenEnabled', false);
    const t = await setup();
    await t.open();
    expect(q(t.s, '.fullscreen-toggle')).toBeNull();
  });

  it('enters full screen on the stage, shows the exit label, and Esc (the browser leaving) returns focus to the button', async () => {
    const requestFullscreen = vi.fn(async () => undefined);
    define(document, 'fullscreenEnabled', true);
    define(HTMLElement.prototype, 'requestFullscreen', requestFullscreen);
    define(document, 'exitFullscreen', vi.fn(async () => undefined));
    const t = await setup();
    await t.open();
    const btn = q<HTMLButtonElement>(t.s, '.fullscreen-toggle') as HTMLButtonElement;
    expect(btn.textContent).toBe(FULLSCREEN_LABEL);
    const stage = q<HTMLElement>(t.s, '.map-stage') as HTMLElement;
    btn.click();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(requestFullscreen.mock.contexts[0]).toBe(stage);
    let current: Element | null = stage;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => current });
    stubs.push('fullscreenElement');
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(btn.textContent).toBe(EXIT_FULLSCREEN_LABEL);
    expect(stage.classList.contains('is-fullscreen')).toBe(true);
    // Esc: the browser leaves full screen by itself
    current = null;
    (document.body as HTMLElement).focus();
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(btn.textContent).toBe(FULLSCREEN_LABEL);
    expect(stage.classList.contains('is-fullscreen')).toBe(false);
    expect(document.activeElement).toBe(btn);
  });

  it('the button asks to exit when already full screen', async () => {
    const exit = vi.fn(async () => undefined);
    define(document, 'fullscreenEnabled', true);
    define(HTMLElement.prototype, 'requestFullscreen', vi.fn(async () => undefined));
    define(document, 'exitFullscreen', exit);
    const t = await setup();
    await t.open();
    const stage = q<HTMLElement>(t.s, '.map-stage') as HTMLElement;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => stage });
    stubs.push('fullscreenElement');
    (q(t.s, '.fullscreen-toggle') as HTMLElement).click();
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe('disposal', () => {
  it('destroy removes the map, the full-screen listener and the scroll watcher', async () => {
    const stub = vi.fn(async () => undefined);
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true, writable: true });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { value: stub, configurable: true, writable: true });
    const added: string[] = [];
    const removed: string[] = [];
    const add = document.addEventListener.bind(document);
    const rem = document.removeEventListener.bind(document);
    document.addEventListener = ((type: string, ...rest: unknown[]) => (added.push(type), (add as (...a: unknown[]) => void)(type, ...rest))) as typeof document.addEventListener;
    document.removeEventListener = ((type: string, ...rest: unknown[]) => (removed.push(type), (rem as (...a: unknown[]) => void)(type, ...rest))) as typeof document.removeEventListener;
    try {
      const stop = vi.fn();
      const t = await setup({ deps: { autoLoad: () => true, observe: () => stop } });
      await t.open();
      expect(added).toContain('fullscreenchange');
      t.s.destroy();
      expect(t.fake.handle.destroy).toHaveBeenCalledTimes(1);
      expect(removed).toContain('fullscreenchange');
      expect(stop).toHaveBeenCalled();
      // nothing paints after disposal
      t.s.setDay(dayOf('2026-12-04'), '2026-12-04');
      expect(t.fake.handle.setZoneImage).toHaveBeenCalledTimes(1);
    } finally {
      document.addEventListener = add;
      document.removeEventListener = rem;
      delete (document as unknown as Record<string, unknown>).fullscreenEnabled;
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).requestFullscreen;
    }
  });

  it('hiding the map destroys it too and brings back the button, and showing it again does not refetch the PNG', async () => {
    const t = await setup();
    await t.open();
    (q(t.s, '.hide-3d') as HTMLElement).click();
    expect(t.fake.handle.destroy).toHaveBeenCalledTimes(1);
    expect(q(t.s, 'button.show-3d')).not.toBeNull();
    expect(q(t.s, '.map-toolbar')).toBeNull();
    await t.open();
    expect(t.fake.create).toHaveBeenCalledTimes(2);
    expect(t.loadZones).toHaveBeenCalledTimes(1);
    expect(t.fake.handle.setZoneImage).toHaveBeenCalledTimes(2);
  });

  it('a map that fails to start leaves the button', async () => {
    const t = await setup({ deps: { loadMap: () => Promise.reject(new Error('chunk')) } });
    await t.open();
    expect(q(t.s, 'button.show-3d')).not.toBeNull();
    expect(q(t.s, '.terrain-map-note')?.textContent).toContain('could not be started');
  });
});
