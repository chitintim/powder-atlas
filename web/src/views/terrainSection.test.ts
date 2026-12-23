import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cell, TerrainFile } from '../data/types';
import { sampleResort, sampleTerrain, sampleTerrainIndex } from '../testing/sampleFixtures';
import type { CreateTerrainMap, TerrainMapHandle, TerrainMapOptions } from '../map/terrainMapTypes';
import { runKind, type StyledRuns } from '../lib/terrainRuns';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import {
  createTerrainSection,
  HIDE_3D_LABEL,
  legendItems,
  MAP_FAILED_MESSAGE,
  NO_WEBGL_MESSAGE,
  RANK_CAPTION,
  SHOW_3D_LABEL,
  sunSummary,
  SUN_CAVEAT,
  type TerrainDeps,
  type TerrainSection,
} from './terrainSection';

beforeEach(() => localStorage.clear());

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const kiroro = sampleResort('kiroro');
const dayOf = (date: string): Cell[] => (kiroro.days.find((d) => d.date === date) as (typeof kiroro.days)[number]).cells;
const RESORT = {
  id: 'kiroro',
  name: 'Kiroro',
  lat: kiroro.resort.lat,
  lon: kiroro.resort.lon,
  timezone: kiroro.resort.timezone,
  elevations: { base: kiroro.resort.elevation.base_m, mid: kiroro.resort.elevation.mid_m, top: kiroro.resort.elevation.top_m },
};

interface FakeMap {
  handle: TerrainMapHandle;
  create: ReturnType<typeof vi.fn>;
  options(): TerrainMapOptions;
  runs: ReturnType<typeof vi.fn>;
  selected: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  sun: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

function fakeMap(): FakeMap {
  const runs = vi.fn();
  const selected = vi.fn();
  const focus = vi.fn();
  const sun = vi.fn();
  const destroy = vi.fn();
  const handle: TerrainMapHandle = { getCamera: vi.fn(() => ({ center: [0, 0] as [number, number], zoom: 13, bearing: 10, pitch: 50 })), setCamera: vi.fn(), stopCamera: vi.fn(), setMarker: vi.fn(), setRuns: runs, setSelected: selected, focusRun: focus, setSun: sun, setSlopeOverlay: vi.fn(), setZoneImage: vi.fn(), setZoneOpacity: vi.fn(), setRunColour: vi.fn(), setLayerVisible: vi.fn(), setView: vi.fn(), resetCamera: vi.fn(), destroy };
  let opts: TerrainMapOptions | null = null;
  const create = vi.fn((_el: HTMLElement, o: TerrainMapOptions) => {
    opts = o;
    return handle;
  });
  return { handle, create, options: () => opts as TerrainMapOptions, runs, selected, focus, sun, destroy };
}

function deps(over: Partial<TerrainDeps> = {}, fake: FakeMap = fakeMap()): { deps: Partial<TerrainDeps>; fake: FakeMap } {
  return {
    fake,
    deps: { webgl2: () => true, loadMap: async () => ({ createTerrainMap: fake.create as unknown as CreateTerrainMap }), now: () => new Date('2026-11-30T01:20:00Z'), reducedMotion: () => false, resortFile: async () => null, ...over },
  };
}

async function mount(opts: { terrain?: TerrainFile | null; date?: string; deps?: Partial<TerrainDeps>; index?: boolean } = {}): Promise<TerrainSection> {
  const date = opts.date ?? '2026-11-30';
  const section = createTerrainSection(
    {
      resort: RESORT,
      terrain: Promise.resolve(opts.terrain === undefined ? sampleTerrain('kiroro') : opts.terrain),
      terrainIndex: Promise.resolve(opts.index === false ? null : sampleTerrainIndex()),
      date,
      cells: dayOf(date),
    },
    opts.deps ?? deps().deps,
  );
  document.body.append(section.el);
  await flush();
  return section;
}

const click = (el: Element | null) => (el as HTMLElement).click();
const pistesOf = (f: TerrainFile) => f.runs.features.filter((r) => runKind(r.properties) === 'piste');
const text = (s: TerrainSection) => s.el.textContent ?? '';

describe('terrain section without 3D', () => {
  it('keeps the mount point, shows a ranked list, a legend and the sun controls before any map loads', async () => {
    document.body.innerHTML = '';
    const s = await mount();
    expect(s.mount3d.id).toBe('terrain-3d-mount');
    expect(s.el.querySelector('button.show-3d')?.textContent).toBe(SHOW_3D_LABEL);
    expect(s.el.querySelectorAll('.runs-table tbody tr')).toHaveLength(10);
    expect(s.el.querySelectorAll('.runs-table .run-pick').length).toBe(10);
    expect(s.el.querySelectorAll('.terrain-legend li')).toHaveLength(7);
    expect(s.el.querySelector('input[type=range]')).not.toBeNull();
  });

  it('shows the coverage note from terrain/index.json', async () => {
    document.body.innerHTML = '';
    const idx = sampleTerrainIndex();
    const s = await mount();
    expect(s.el.querySelector('[data-coverage]')?.textContent).toContain(idx.resorts.kiroro?.coverage ?? 'x');
    document.body.innerHTML = '';
    const index = sampleTerrainIndex();
    (index.resorts.kiroro as { coverage: string | null }).coverage = 'sparse OSM data';
    const sparse = createTerrainSection({ resort: RESORT, terrain: Promise.resolve(sampleTerrain('hakkoda')), terrainIndex: Promise.resolve(index), date: '2026-11-30', cells: dayOf('2026-11-30') }, deps().deps);
    await flush();
    expect(sparse.el.querySelector('[data-coverage]')?.textContent).toContain('sparse OSM data');
    expect(sparse.el.querySelector('[data-coverage]')?.textContent).toContain('Few runs are mapped');
  });

  it('says how many area-mapped pistes are not shown, only when there are some', async () => {
    document.body.innerHTML = '';
    const index = sampleTerrainIndex();
    (index.resorts.kiroro as { polygon_runs_skipped?: number }).polygon_runs_skipped = 20;
    const withSkips = createTerrainSection({ resort: RESORT, terrain: Promise.resolve(sampleTerrain('kiroro')), terrainIndex: Promise.resolve(index), date: '2026-11-30', cells: dayOf('2026-11-30') }, deps().deps);
    await flush();
    expect(withSkips.el.querySelector('[data-polygons-skipped]')?.textContent).toBe('20 pistes mapped as areas in OpenStreetMap are not shown.');
    document.body.innerHTML = '';
    (index.resorts.kiroro as { polygon_runs_skipped?: number }).polygon_runs_skipped = 0;
    const none = createTerrainSection({ resort: RESORT, terrain: Promise.resolve(sampleTerrain('kiroro')), terrainIndex: Promise.resolve(index), date: '2026-11-30', cells: dayOf('2026-11-30') }, deps().deps);
    await flush();
    expect(none.el.querySelector('[data-polygons-skipped]')).toBeNull();
  });

  it('says so when a resort has no terrain file', async () => {
    document.body.innerHTML = '';
    const s = await mount({ terrain: null });
    expect(s.el.querySelector('.terrain-body')?.textContent).toContain('No run data');
    expect(s.el.querySelector('button.show-3d')).toBeNull();
  });

  it('a resort with lifts but no runs says the map shows lifts only', async () => {
    document.body.innerHTML = '';
    const t = sampleTerrain('kiroro');
    t.runs.features = [];
    const f = deps();
    const s = await mount({ terrain: t, deps: f.deps });
    expect(text(s)).toContain('lifts only');
    expect(s.el.querySelector('.runs-table')).toBeNull();
    click(s.el.querySelector('button.show-3d'));
    await flush();
    expect(f.fake.options().runs.features).toHaveLength(0);
    expect(f.fake.options().lifts.features.length).toBeGreaterThan(0);
  });

  it('no WebGL 2: a calm message, no map, the ranked list still works', async () => {
    document.body.innerHTML = '';
    const loadMap = vi.fn();
    const s = await mount({ deps: { webgl2: () => false, loadMap } });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    expect(loadMap).not.toHaveBeenCalled();
    expect(s.el.querySelector('.terrain-map-note')?.textContent).toBe(NO_WEBGL_MESSAGE);
    expect((s.el.querySelector('.terrain-map-note') as HTMLElement).hidden).toBe(false);
    const first = s.el.querySelector('.run-pick') as HTMLElement;
    first.click();
    expect(s.el.querySelector('.run-detail-title')?.textContent).toBe(first.textContent);
  });

  it('the default dependencies treat the test browser as having no WebGL 2', async () => {
    document.body.innerHTML = '';
    const s = await mount({ deps: {} });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    expect(s.el.querySelector('.terrain-map-note')?.textContent).toBe(NO_WEBGL_MESSAGE);
  });

  it('a map library that fails to load leaves the button and a message', async () => {
    document.body.innerHTML = '';
    const s = await mount({ deps: { webgl2: () => true, loadMap: () => Promise.reject(new Error('chunk failed')) } });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    expect(s.el.querySelector('.terrain-map-note')?.textContent).toBe(MAP_FAILED_MESSAGE);
    expect(s.el.querySelector('button.show-3d')?.textContent).toBe(SHOW_3D_LABEL);
    expect(s.el.querySelectorAll('.runs-table tbody tr').length).toBeGreaterThan(0);
  });
});

describe('terrain section with a map', () => {
  it('loads the map only on request, with data, the index camera and the sun', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    expect(f.fake.create).not.toHaveBeenCalled();
    click(s.el.querySelector('button.show-3d'));
    await flush();
    expect(f.fake.create).toHaveBeenCalledTimes(1);
    const o = f.fake.options();
    const file = sampleTerrain('kiroro');
    expect(o.runs.features).toHaveLength(pistesOf(file).length);
    expect(pistesOf(file).length).toBeLessThan(file.runs.features.length);
    expect(o.lifts.features).toHaveLength(file.lifts.features.length);
    expect(o.camera).toMatchObject({ kind: 'camera', pitch: 60, bearing: sampleTerrainIndex().resorts.kiroro?.camera?.bearing });
    expect(o.reducedMotion).toBe(false);
    expect(o.sun.elevation).toBeGreaterThan(0);
    expect(s.el.querySelector('.terrain-map')?.getAttribute('aria-label')).toContain('ranked run list');
    expect(s.el.querySelector('.terrain-toolbar')?.textContent).toContain(HIDE_3D_LABEL);
  });

  it('hiding the 3D view destroys the map and brings the button back', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    click([...s.el.querySelectorAll('.terrain-toolbar button')].find((b) => b.textContent === HIDE_3D_LABEL) ?? null);
    expect(f.fake.destroy).toHaveBeenCalledTimes(1);
    expect(s.el.querySelector('button.show-3d')).not.toBeNull();
  });

  it('changing the day re-colours through setRuns (no rebuild) and updates the detail panel', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    const before = f.fake.options().runs;
    s.setDay(dayOf('2026-12-04'), '2026-12-04');
    expect(f.fake.create).toHaveBeenCalledTimes(1);
    expect(f.fake.runs).toHaveBeenCalledTimes(1);
    const after = f.fake.runs.mock.calls[0]?.[0] as StyledRuns;
    expect(after.features).toHaveLength(before.features.length);
    expect(after.features.length).toBe(pistesOf(sampleTerrain('kiroro')).length);
    const steps = (fc: StyledRuns) => fc.features.map((x) => x.properties.step).join(',');
    expect(steps(after)).not.toBe(steps(before));
    // the same join, computed independently
    const cells = dayOf('2026-12-04');
    const file = sampleTerrain('kiroro');
    const idx = new Map(after.features.map((x) => [x.properties.id, x.properties]));
    for (const r of pistesOf(file)) {
      const c = cells.find((x) => x.band === r.properties.band && x.aspect === r.properties.aspect);
      expect(idx.get(r.properties.id)?.score).toBe(c ? c.score : -1);
    }
    // runs with no aspect stay grey on every day
    const flat = pistesOf(file).find((r) => r.properties.aspect === null);
    expect(flat).toBeDefined();
    expect(idx.get((flat as (typeof file.runs.features)[number]).properties.id)?.step).toBe(-1);
  });

  it('picking a run in the ranked list highlights it, moves the camera and fills the detail panel', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    const btn = s.el.querySelectorAll<HTMLElement>('.run-pick')[2] as HTMLElement;
    const id = btn.dataset.runId as string;
    btn.click();
    expect(f.fake.selected).toHaveBeenLastCalledWith(id);
    expect(f.fake.focus).toHaveBeenCalledTimes(1);
    const bounds = f.fake.focus.mock.calls[0]?.[0] as number[];
    expect(bounds).toHaveLength(4);
    const panel = s.el.querySelector('.run-detail') as HTMLElement;
    expect(panel.querySelector('.run-detail-title')?.textContent).toBe(btn.textContent);
    const labels = [...panel.querySelectorAll('dt')].map((d) => d.textContent);
    expect(labels).toEqual(['Difficulty', 'Grooming', 'Length', 'Elevation', 'Slope', 'Faces', 'Height on the mountain']);
    expect(panel.querySelector('.score-chip')?.textContent).toMatch(/^\d+$/);
    expect(panel.querySelectorAll('.why-list li').length).toBeGreaterThanOrEqual(2);
    expect(panel.textContent).toContain('estimated from the run');
    expect(s.el.querySelector(`.run-pick[data-run-id="${id}"]`)?.getAttribute('aria-pressed')).toBe('true');
    expect(s.el.querySelectorAll('.run-pick[aria-pressed=true]')).toHaveLength(1);
  });

  it('clicking a run on the map does the same, including a flat (grey) run that is not in the ranked list', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    const flat = pistesOf(sampleTerrain('kiroro')).find((r) => r.properties.aspect === null)!;
    f.fake.options().onRunClick(flat.properties.id);
    expect(f.fake.selected).toHaveBeenLastCalledWith(flat.properties.id);
    const panel = s.el.querySelector('.run-detail') as HTMLElement;
    expect(panel.textContent).toContain('Flat or no clear facing');
    expect(panel.textContent).toContain('No score');
    expect(panel.querySelector('.score-chip')).toBeNull();
    f.fake.options().onRunClick('not-a-run');
    expect(s.el.querySelector('.run-detail')?.textContent).toContain('Choose a run');
  });

  it('shows every difficulty that occurs; unchecking one hides those runs on the map and in the list', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    const file = sampleTerrain('kiroro');
    const boxes = [...s.el.querySelectorAll<HTMLInputElement>('.terrain-filters input[type=checkbox]:not(.hide-groomed)')];
    const labels = [...s.el.querySelectorAll('.terrain-filters .filter-row:first-of-type .check')].map((l) => l.textContent);
    expect(labels).toContain('Intermediate');
    const idx = labels.indexOf('Intermediate');
    const nInter = pistesOf(file).filter((r) => r.properties.difficulty === 'intermediate').length;
    expect(nInter).toBeGreaterThan(0);
    (boxes[idx] as HTMLInputElement).checked = false;
    boxes[idx]?.dispatchEvent(new Event('change', { bubbles: true }));
    const fc = f.fake.runs.mock.calls.at(-1)?.[0] as StyledRuns;
    expect(fc.features).toHaveLength(pistesOf(file).length - nInter);
  });

  it('backcountry routes are off by default; the switch adds them to the map and lists them apart with the tag', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    const file = sampleTerrain('kiroro');
    const back = file.runs.features.filter((r) => runKind(r.properties) === 'backcountry');
    expect(back.length).toBeGreaterThan(0);
    expect(s.el.querySelector('.backcountry-list')).toBeNull();
    expect(s.el.querySelector('.runs-table')?.textContent).not.toContain('Backcountry route');
    f.fake.options().onRunClick(pistesOf(file)[0]!.properties.id);
    const box = s.el.querySelector<HTMLInputElement>('input.show-backcountry') as HTMLInputElement;
    expect(box.parentElement?.textContent).toBe('Also show ungroomed and backcountry routes');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    const fc = f.fake.runs.mock.calls.at(-1)?.[0] as StyledRuns;
    expect(fc.features).toHaveLength(pistesOf(file).length + back.length);
    const tables = s.el.querySelectorAll('.runs-table');
    expect(tables).toHaveLength(2);
    expect(tables[0]?.textContent).not.toContain('Backcountry route');
    const rows = s.el.querySelectorAll('.backcountry-list tbody tr');
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((r) => expect(r.textContent).toContain('Backcountry route: not patrolled or controlled'));
    expect(s.el.querySelector('.terrain-filters')?.textContent).not.toMatch(/off-piste-style|where most/);
    // the detail panel carries the tag too
    f.fake.options().onRunClick(back[0]!.properties.id);
    expect(s.el.querySelector('.run-detail .run-tag')?.textContent).toBe('Backcountry route: not patrolled or controlled');
    // switching off again drops a selected backcountry run
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(f.fake.selected).toHaveBeenLastCalledWith(null);
  });

  it('the sun slider recomputes the text and moves the hillshade light', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps, date: '2026-12-02' });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    const input = s.el.querySelector<HTMLInputElement>('input.sun-range') as HTMLInputElement;
    expect(input.min).toBe('420');
    expect(input.max).toBe('1080');
    expect(input.step).toBe('30');
    expect(input.value).toBe('600');
    expect(s.el.querySelector('.sun-out')?.textContent).toBe('10:00');
    const noon = (v: string) => {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    noon('720');
    expect(s.el.querySelector('.sun-out')?.textContent).toBe('12:00');
    const p1 = s.el.querySelector('.sun-position')?.textContent ?? '';
    expect(p1).toMatch(/elevation \d+°/);
    expect(s.el.querySelector('.sun-lit')?.textContent).toContain('S');
    const last = f.fake.sun.mock.calls.at(-1)?.[0] as { azimuth: number; elevation: number };
    expect(last.elevation).toBeGreaterThan(20);
    expect(last.elevation).toBeLessThan(30);
    expect(s.el.querySelector('.sun-text')?.textContent).toContain('no cast shadows from surrounding terrain yet');
    noon('1080');
    expect(s.el.querySelector('.sun-position')?.textContent).toContain('below the horizon');
    expect(s.el.querySelector('.sun-lit')?.textContent).toContain('No direct sun');
  });

  it('default time is 10:00, or now when the day is today', async () => {
    document.body.innerHTML = '';
    const other = await mount({ date: '2026-12-02' });
    expect(other.el.querySelector('.sun-out')?.textContent).toBe('10:00');
    const today = await mount({ date: '2026-11-30' });
    expect(today.el.querySelector('.sun-out')?.textContent).toBe('10:30'); // now = 10:20 JST
  });

  it('the day change keeps a time the visitor chose, but resets the untouched default', async () => {
    document.body.innerHTML = '';
    const s = await mount({ date: '2026-11-30' });
    s.setDay(dayOf('2026-12-02'), '2026-12-02');
    expect(s.el.querySelector('.sun-out')?.textContent).toBe('10:00');
    const input = s.el.querySelector<HTMLInputElement>('input[type=range]') as HTMLInputElement;
    input.value = '840';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    s.setDay(dayOf('2026-12-03'), '2026-12-03');
    expect(s.el.querySelector('.sun-out')?.textContent).toBe('14:00');
  });

  it('destroy tears the map down', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    s.destroy();
    expect(f.fake.destroy).toHaveBeenCalled();
  });
});

describe('pure helpers', () => {
  it('sunSummary lists lit and shaded aspects, and the night case', () => {
    const day = sunSummary({ azimuth: 180, elevation: 20 });
    expect(day.lit).toBe('Direct sun on a 30° slope facing: E, SE, S, SW, W.');
    expect(day.shaded).toBe('Facing away from the sun: N, NE, NW.');
    const night = sunSummary({ azimuth: 10, elevation: -8 });
    expect(night.position).toContain('below the horizon');
    expect(night.lit).toBe('No direct sun on any slope.');
  });
  it('the shadow caveat is always shown', () => {
    expect(SUN_CAVEAT).toContain('no cast shadows from surrounding terrain yet');
  });
  it('legend has the five steps, unknown grey and lifts', () => {
    const items = legendItems();
    expect(items.map((i) => i.kind)).toEqual(['step', 'step', 'step', 'step', 'step', 'unknown', 'lift']);
    expect(items[5]?.label).toContain('Flat or no clear facing');
  });
});

describe('focus, live regions and standing text', () => {
  it('pressing a run keeps keyboard focus on that run button after the table is redrawn', async () => {
    document.body.innerHTML = '';
    const s = await mount();
    const btn = s.el.querySelectorAll<HTMLElement>('.run-pick')[1] as HTMLElement;
    const id = btn.dataset.runId as string;
    btn.focus();
    btn.click();
    expect(document.activeElement?.getAttribute('data-run-id')).toBe(id);
    expect(document.activeElement).not.toBe(btn); // a new element, focused again
  });

  it('Show 3D moves focus to the map region; Hide 3D focuses the new Show button', async () => {
    document.body.innerHTML = '';
    const f = deps();
    const s = await mount({ deps: f.deps });
    const show = s.el.querySelector('button.show-3d') as HTMLElement;
    show.focus();
    show.click();
    await flush();
    const region = s.el.querySelector('.terrain-map') as HTMLElement;
    expect(region.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(region);
    click([...s.el.querySelectorAll('.terrain-toolbar button')].find((b) => b.textContent === HIDE_3D_LABEL) ?? null);
    expect(document.activeElement).toBe(s.el.querySelector('button.show-3d'));
  });

  it('a failed map start puts focus back on the Show button', async () => {
    document.body.innerHTML = '';
    const s = await mount({ deps: { webgl2: () => true, loadMap: () => Promise.reject(new Error('x')) } });
    click(s.el.querySelector('button.show-3d'));
    await flush();
    expect(document.activeElement).toBe(s.el.querySelector('button.show-3d'));
  });

  it('sun text, run detail and terrain body are not live regions; one short status announces the pick', async () => {
    document.body.innerHTML = '';
    const s = await mount();
    expect(s.el.querySelector('.sun-text')?.closest('[aria-live]')).toBeNull();
    expect(s.el.querySelector('.run-detail')?.closest('[aria-live]')).toBeNull();
    expect(s.el.querySelector('.terrain-body')?.closest('[aria-live]')).toBeNull();
    const status = s.el.querySelector('[role=status].visually-hidden') as HTMLElement;
    expect(status.textContent).toBe('');
    const btn = s.el.querySelector('.run-pick') as HTMLElement;
    btn.click();
    expect(status.textContent).toMatch(/^Selected run: .+, score \d+\.$/);
    expect(s.el.querySelectorAll('[aria-live]')).toHaveLength(0);
  });

  it('prints the standing disclaimer verbatim under the 3D area before the map starts, points to the avalanche section, and captions the ranking', async () => {
    document.body.innerHTML = '';
    const s = await mount();
    expect(s.el.querySelector('.av-disclaimer-3d')?.textContent).toBe(STANDING_DISCLAIMER);
    const pointer = s.el.querySelector('.terrain-av-pointer');
    expect(pointer?.textContent).toBe('This map shows snow quality only. It says nothing about avalanche conditions or which slopes to ski: see Avalanche information below.');
    expect(pointer?.querySelector('a')?.getAttribute('href')).toBe('#avalanche-heading');
    expect(s.el.querySelector('.rank-caption')?.textContent).toBe(RANK_CAPTION);
    expect(RANK_CAPTION).toBe('Ranked by modelled snow quality only. It does not say whether a run is open, groomed, patrolled or safe. Map data can be wrong.');
  });

  it('marks Japanese run names with lang="ja"', async () => {
    document.body.innerHTML = '';
    const t = sampleTerrain('kiroro');
    const target = pistesOf(t).find((r) => r.properties.band && r.properties.aspect)!;
    target.properties.name = 'パノラマ林道';
    const s = await mount({ terrain: t });
    const btn = s.el.querySelector(`.run-pick[data-run-id="${target.properties.id}"]`) as HTMLElement | null;
    // it may be below the top 10: show them all
    if (!btn) click(s.el.querySelector('.show-all'));
    const b = s.el.querySelector(`.run-pick[data-run-id="${target.properties.id}"]`) as HTMLElement;
    expect(b.getAttribute('lang')).toBe('ja');
    b.click();
    expect(s.el.querySelector('.run-detail-title')?.getAttribute('lang')).toBe('ja');
  });
});
