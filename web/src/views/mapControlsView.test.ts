import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cell, ResortFile, ZoneIndex } from '../data/types';
import type { CreateTerrainMap, TerrainMapHandle, TerrainMapOptions } from '../map/terrainMapTypes';
import { getPrefs, reloadPrefs, setPrefs } from '../lib/prefs';
import { PLAY_STEP_MS } from '../lib/mapFrames';
import { TOUR_DWELL_MS, TOUR_MOVE_MS, TOUR_NOTE, TOUR_PITCH } from '../lib/mapTour';
import { sampleResort, sampleTerrain, sampleTerrainIndex } from '../testing/sampleFixtures';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { createTerrainSection, TOUR_CHECK_MS, TOUR_LABEL, TOUR_SLOPE_REASON, type TerrainSection } from './terrainSection';

const file = sampleResort('kiroro') as ResortFile;
const cells: Cell[] = (file.days[0] as (typeof file.days)[number]).cells;
const first = (file.days[0] as (typeof file.days)[number]).date;
const CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [[140.97, 43.08], [141.04, 43.08], [141.04, 43.04], [140.97, 43.04]];
const ZONES: ZoneIndex = { resorts: { kiroro: { png: 'zones/kiroro.png', width: 40, height: 10, corners: CORNERS, band_thresholds_m: { base_mid: 700, mid_top: 1000 }, ground_resolution_m: 14 } } };
const CAMERA = { center: [140.99, 43.06] as [number, number], zoom: 13.4, bearing: 20, pitch: 55 };

const flush = async () => {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(0);
};

// Four blocks of 10 by 10 pixels: upper north, upper east, mid south and lower west.
const ZONE_PIXELS = new Uint8ClampedArray(Array.from({ length: 400 }, (_, i) => [17, 19, 13, 7][Math.floor((i % 40) / 10)] as number).flatMap((code) => [code, 0, 0, 255]));

async function open(reduced = false, extra: { onDayChange?: (date: string, s: TerrainSection) => void } = {}) {
  document.body.innerHTML = '';
  const handle = { setRuns: vi.fn(), setSelected: vi.fn(), focusRun: vi.fn(), setSun: vi.fn(), setSlopeOverlay: vi.fn(), setZoneImage: vi.fn(), setZoneOpacity: vi.fn(), setRunColour: vi.fn(), setLayerVisible: vi.fn(), setView: vi.fn(), resetCamera: vi.fn(), destroy: vi.fn(), getCamera: vi.fn(() => CAMERA), setCamera: vi.fn(), stopCamera: vi.fn(), setMarker: vi.fn() } satisfies TerrainMapHandle;
  let options!: TerrainMapOptions;
  const s: TerrainSection = createTerrainSection(
    {
      resort: { id: 'kiroro', name: 'Kiroro', lat: file.resort.lat, lon: file.resort.lon, timezone: file.resort.timezone, elevations: { base: 570, mid: 800, top: 1180 }, country: 'JP' },
      terrain: Promise.resolve(sampleTerrain('kiroro')),
      terrainIndex: Promise.resolve(sampleTerrainIndex()),
      zoneIndex: async () => ZONES,
      date: first,
      cells,
      file,
      ...(extra.onDayChange ? { onDayChange: (d: string) => extra.onDayChange!(d, s) } : {}),
    },
    {
      webgl2: () => true,
      loadMap: async () => ({ createTerrainMap: ((_: HTMLElement, o: TerrainMapOptions) => ((options = o), handle)) as CreateTerrainMap }),
      loadZones: async () => (async () => ({ width: 40, height: 10, rgba: ZONE_PIXELS, toUrl: () => 'data:,' })) as never,
      now: () => new Date(`${first}T01:00:00Z`),
      reducedMotion: () => reduced,
      autoLoad: () => false,
    },
  );
  document.body.append(s.el);
  await flush();
  (s.el.querySelector('button.show-3d') as HTMLElement).click();
  await flush();
  const q = <T extends HTMLElement>(sel: string) => s.el.querySelector(sel) as T;
  return { s, handle, q, options: () => options };
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  reloadPrefs();
});
afterEach(() => vi.useRealTimers());

describe('stepping and playing the days', () => {
  it('steps with buttons, repaints the map and says which day is a forecast', async () => {
    const t = await open();
    expect(t.q('.map-day-label').textContent).toContain('today, forecast');
    expect(t.q<HTMLButtonElement>('.map-prev').disabled).toBe(true);
    t.q('.map-next').click();
    expect(t.q('.map-day-label').textContent).toMatch(/forecast, (confident|fairly confident|uncertain)/);
    expect(t.handle.setZoneImage).toHaveBeenCalledTimes(2);
  });

  it('Play advances every 1.5 s, stops on any touch, and stops at the last day', async () => {
    const t = await open();
    const label = () => t.q('.map-day-label').textContent;
    const start = label();
    t.q('.map-play').click();
    await vi.advanceTimersByTimeAsync(PLAY_STEP_MS);
    expect(label()).not.toBe(start);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    const stopped = label();
    await vi.advanceTimersByTimeAsync(PLAY_STEP_MS * 3);
    expect(label()).toBe(stopped);
    t.q('.map-play').click();
    await vi.advanceTimersByTimeAsync(PLAY_STEP_MS * (file.days.length + 2));
    expect(t.q<HTMLButtonElement>('.map-next').disabled).toBe(true);
    expect(t.q<HTMLButtonElement>('.map-play').disabled).toBe(true);
    expect(t.q('.map-play').textContent).toBe('Play');
  });

  it('has no Play button for visitors who ask for less motion', async () => {
    const t = await open(true);
    expect(t.s.el.querySelector('.map-play')).toBeNull();
    expect(t.s.el.querySelector('.map-next')).not.toBeNull();
  });

  it('the powder view switches the patches, draws runs plain, and is never called snow depth', async () => {
    const t = await open();
    t.q('[data-map-view="depth"]').click();
    expect(t.handle.setRunColour).toHaveBeenLastCalledWith('plain');
    expect(t.q('.map-legend').textContent).toContain('Modelled powder');
    expect(t.s.el.textContent).not.toMatch(/snow depth/i);
    t.q('[data-map-view="score"]').click();
    expect(t.handle.setRunColour).toHaveBeenLastCalledWith('score');
  });
});

describe('one chosen day for the page and the map', () => {
  const page = (days: string[]) => (date: string, s: TerrainSection) => {
    days.push(date);
    const d = file.days.find((x) => x.date === date)!;
    s.setDay(d.cells, d.date);
  };

  it('asks the page for the day, once per step, and draws it once', async () => {
    const days: string[] = [];
    const t = await open(false, { onDayChange: page(days) });
    const drawn = t.handle.setZoneImage.mock.calls.length;
    t.q('.map-next').click();
    expect(days).toEqual([file.days[1]!.date]);
    expect(t.handle.setZoneImage.mock.calls.length).toBe(drawn + 1);
  });

  it('keeps playing while the page answers each step, and a day chosen on the page stops it', async () => {
    const days: string[] = [];
    const t = await open(false, { onDayChange: page(days) });
    t.q('.map-play').click();
    await vi.advanceTimersByTimeAsync(PLAY_STEP_MS * 3);
    expect(days).toEqual(file.days.slice(1, 4).map((d) => d.date));
    expect(t.q('.map-play').textContent).toBe('Pause');
    t.s.setDay(file.days[0]!.cells, first);
    expect(t.q('.map-play').textContent).toBe('Play');
    await vi.advanceTimersByTimeAsync(PLAY_STEP_MS * 3);
    expect(days).toHaveLength(3);
    expect(t.q<HTMLButtonElement>('.map-prev').disabled).toBe(true);
  });

  it('keeps keyboard focus on the step buttons at either end', async () => {
    const t = await open();
    t.q('.map-next').focus();
    for (let i = 0; i < file.days.length; i++) t.q('.map-next').click();
    expect(document.activeElement).toBe(t.q('.map-prev'));
  });
});

describe('wind', () => {
  it('follows the hour and turns with the map', async () => {
    const t = await open();
    expect(t.q('.map-wind').textContent).toMatch(/^Model wind, upper mountain, \d\d:00: (from the .+, \d+\s?km\/h|not available)$/);
    const arrow = t.q('.map-wind-arrow') as unknown as SVGElement;
    const before = arrow.style.transform;
    t.options().onBearing?.(90);
    if (before) expect(arrow.style.transform).not.toBe(before);
  });
});

describe('units changed while the map is open', () => {
  it('rewrites the legend and the tapped card', async () => {
    const t = await open();
    t.q('[data-map-view="depth"]').click();
    t.options().onPointer?.({ lon: 140.975, lat: 43.07, pinned: true, elevation: 1000, });
    expect(t.q('.map-legend').textContent).toMatch(/50\scm or more/);
    expect(t.q('.map-readout').textContent).toMatch(/1,000\sm/);
    setPrefs({ units: { ...getPrefs().units, snow: 'in', length: 'ft' } });
    expect(t.q('.map-legend').textContent).not.toMatch(/\d\s?cm/);
    expect(t.q('.map-readout').textContent).toContain('ft');
    expect(t.q('.map-readout').textContent).not.toMatch(/\d\s?cm/);
  });
});

describe('Show me round', () => {
  const caption = (t: Awaited<ReturnType<typeof open>>) => t.q('.tour-caption');

  it('turns through the captioned sides that have ground, then returns to where it started', async () => {
    const t = await open();
    expect(t.handle.setView).not.toHaveBeenCalled();
    t.q('.map-tour').click();
    await flush();
    expect(t.handle.setView).toHaveBeenLastCalledWith(180, TOUR_PITCH, TOUR_MOVE_MS, expect.any(Array), expect.any(Number));
    expect(caption(t).textContent).toMatch(/^Upper mountain, north-facing ground: .+ View 1 of 4\./);
    expect(caption(t).textContent).toContain(TOUR_NOTE);
    await vi.advanceTimersByTimeAsync((TOUR_MOVE_MS + TOUR_DWELL_MS) * 4);
    expect(t.handle.setView).toHaveBeenCalledTimes(4);
    expect(t.handle.setCamera).toHaveBeenLastCalledWith(CAMERA);
    expect(caption(t).hidden).toBe(true);
    expect(t.s.el.querySelector('.av-disclaimer-3d')?.textContent).toBe(STANDING_DISCLAIMER);
  });

  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    it(`stops where it is on a ${type}`, async () => {
      const t = await open();
      t.q('.map-tour').click();
      await flush();
      t.q('.terrain-map').dispatchEvent(new Event(type, { bubbles: true }));
      expect(t.handle.stopCamera).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60000);
      expect(t.handle.setView).toHaveBeenCalledTimes(1);
      expect(t.handle.setCamera).not.toHaveBeenCalled();
      expect(t.q('.map-tour').textContent).toBe(TOUR_LABEL);
    });
  }

  it('under reduced motion it waits for each press and never runs a timer', async () => {
    const t = await open(true);
    t.q('.map-tour').click();
    await vi.advanceTimersByTimeAsync(60000);
    await flush();
    expect(t.handle.setView).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) t.q('.map-tour').click();
    expect(t.handle.setView).toHaveBeenCalledTimes(4);
    t.q('.map-tour').click();
    expect(t.handle.setCamera).toHaveBeenLastCalledWith(CAMERA);
  });

  it('captions a view only once the ground drawn in the middle of the screen is what it names', async () => {
    const t = await open();
    const aimed = () => t.handle.setView.mock.lastCall![3] as [number, number];
    let hidden = false;
    // The second time round a ridge is in the way: the middle of the screen is off the named ground.
    (t.handle as TerrainMapHandle).viewCentre = () => (hidden ? [0, 0] : aimed());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    t.q('.map-tour').click();
    await flush();
    expect(caption(t).querySelector('.tour-view')!.textContent).toBe('View 1 of 4.');
    await vi.advanceTimersByTimeAsync(TOUR_MOVE_MS + TOUR_CHECK_MS);
    expect(caption(t).textContent).toMatch(/^Upper mountain, north-facing ground: .+ View 1 of 4\./);
    hidden = true;
    await vi.advanceTimersByTimeAsync(TOUR_DWELL_MS - TOUR_CHECK_MS + TOUR_MOVE_MS + TOUR_CHECK_MS);
    expect(caption(t).querySelector('.tour-view')!.textContent).toBe('View 2 of 4.');
    expect(caption(t).textContent).toContain(TOUR_NOTE);
    expect(t.handle.setMarker).toHaveBeenLastCalledWith(null);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('goes back to the start when Stop is pressed', async () => {
    const t = await open();
    t.q('.map-tour').click();
    await flush();
    expect(t.q('.map-tour').textContent).toBe('Stop');
    t.q('.map-tour').click();
    expect(t.handle.setCamera).toHaveBeenLastCalledWith(CAMERA);
    expect(caption(t).hidden).toBe(true);
  });

  it('switches the patches to the score before it captions scores', async () => {
    const t = await open();
    t.q('[data-map-view="depth"]').click();
    t.q('.map-tour').click();
    await flush();
    expect(t.q('[data-map-view="score"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('is shown but disabled, with the reason in words, while the slope-angle layer is on', async () => {
    localStorage.setItem('powder-atlas.map-layers.v1', JSON.stringify({ slope: true }));
    document.body.innerHTML = '';
    const slope = { schema_version: 1 as const, attribution: {}, resorts: { kiroro: { png: 'slope/kiroro.png', corners: CORNERS, ground_resolution_m: 14, dem_source: 'x', classes: [{ min_deg: 30, max_deg: null, color: '#c0a0f6', alpha: 0.7 }], share_by_class: {} } } };
    const t = await openWithSlope(slope as never);
    const button = t.querySelector('.map-tour') as HTMLButtonElement;
    expect(button.hidden).toBe(false);
    expect(button.disabled).toBe(true);
    const reason = document.getElementById(button.getAttribute('aria-describedby') as string) as HTMLElement;
    expect(reason.textContent).toBe(TOUR_SLOPE_REASON);
    expect(reason.hidden).toBe(false);
    const box = t.querySelector('input.slope-toggle') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(button.disabled).toBe(false);
    expect(reason.hidden).toBe(true);
  });
});

async function openWithSlope(slope: never): Promise<HTMLElement> {
  const s = createTerrainSection(
    { resort: { id: 'kiroro', name: 'Kiroro', lat: 43, lon: 141, timezone: 'Asia/Tokyo', elevations: { base: 570, mid: 800, top: 1180 } }, terrain: Promise.resolve(sampleTerrain('kiroro')), terrainIndex: Promise.resolve(null), slopeIndex: async () => slope, zoneIndex: async () => ZONES, date: first, cells },
    { webgl2: () => true, loadMap: async () => ({ createTerrainMap: (() => ({ setRuns: vi.fn(), setSelected: vi.fn(), setSun: vi.fn(), setSlopeOverlay: vi.fn(), setZoneImage: vi.fn(), setRunColour: vi.fn(), destroy: vi.fn() })) as never }), autoLoad: () => false, reducedMotion: () => false, loadZones: async () => (async () => ({ width: 40, height: 10, rgba: ZONE_PIXELS, toUrl: () => 'data:,' })) as never },
  );
  document.body.append(s.el);
  await flush();
  (s.el.querySelector('button.show-3d') as HTMLElement).click();
  await flush();
  return s.el;
}
