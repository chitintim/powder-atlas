import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cell, Hourly, ImageCorners } from '../data/types';
import { createDemFailover, FAILOVER_WINDOW_MS } from './demFailover';
import { DEM, DEM_FALLBACK } from '../config/sources';
import { liftKind, liftText } from './liftKinds';
import { createPlayer, mapFrames, PLAY_STEP_MS } from './mapFrames';
import { compositeHex, depthStep, depthStepLabels, MAP_LAND, MAP_RAMP, mapRamp, mapNoValue, rampColour } from './mapRamp';
import { renderMapLegend } from '../views/mapLegend';
import { aboutHeight, PATCH_NOTE, patchText, powderText, scoreText } from './mapReadout';
import { TOUR_MIN_CLEAR, TOUR_NOTE, tourPatches, tourStops } from './mapTour';
import { windArrowAngle, windAt, windText } from './mapWind';
import { contrastRatio, SCORE_STEPS } from './scoreScale';
import { cameraLimits } from './terrainRuns';
import { ZONE_DEFAULT_OPACITY } from './zoneConstants';
import { buildZoneLut, zoneAt, zoneCode, zoneTerrain } from './zones';

const cell = (band: Cell['band'], aspect: Cell['aspect'], score: number, depth: number | null = 20, cls: Cell['class'] = 'settled_powder'): Cell => ({
  band,
  aspect,
  score,
  class: cls,
  powder_depth_cm: depth,
  powder_depth_low_cm: depth === null ? null : 15,
  powder_depth_high_cm: depth === null ? null : 30,
  surface_density_kg_m3: 80,
  components: { depth: 1, density: 1, wind: 1, surface: 1, layering: 1, underneath: 1 },
  flags: [],
  why: [],
});

describe('powder map colours', () => {
  for (const [theme, dark, ground] of [['light', false, MAP_LAND.light], ['dark', true, MAP_LAND.dark]] as const) {
    const drawn = mapRamp(dark).map((c) => compositeHex(c, ground, ZONE_DEFAULT_OPACITY));
    const against = drawn.map((c) => contrastRatio(c, ground));

    it(`${theme}: as drawn, the lowest step stands off the ground and the best stands out most`, () => {
      expect(drawn).toHaveLength(SCORE_STEPS.length);
      expect(against[0]).toBeGreaterThanOrEqual(1.5);
      expect(against[4]).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < drawn.length; i++) {
        expect(against[i]).toBeGreaterThan(against[i - 1] as number);
        expect(contrastRatio(drawn[i] as string, drawn[i - 1] as string), `steps ${i - 1}/${i}`).toBeGreaterThanOrEqual(1.25);
      }
    });

    it(`${theme}: is blue at every step, never the accent or the wind colour`, () => {
      for (const c of mapRamp(dark)) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
        expect(b).toBeGreaterThan(g);
        expect(g).toBeGreaterThan(r);
        expect(['#0b6670', '#6cc3c9', '#6a4c9c', '#b9a4e6']).not.toContain(c);
      }
      expect(rampColour(0, dark)).toBe(mapRamp(dark)[0]);
      expect(rampColour(100, dark)).toBe(mapRamp(dark)[4]);
    });
  }

  it('the legend says which way to read it in each theme, with the colours as drawn', () => {
    const state = { powder: true, runs: true, lifts: false, slope: false, runColour: 'score' as const, scheme: 'europe' as const, difficulties: [] };
    const light = renderMapLegend({ ...state, dark: false });
    const night = renderMapLegend({ ...state, dark: true });
    expect(light.textContent).toContain('Darker is better.');
    expect(night.textContent).toContain('On this dark map, brighter is better.');
    expect(night.textContent).not.toContain('Darker');
    const top = night.querySelectorAll<HTMLElement>('.legend-step')[4] as HTMLElement;
    const probe = document.createElement('i');
    probe.style.background = compositeHex(mapRamp(true)[4] as string, MAP_LAND.dark, ZONE_DEFAULT_OPACITY);
    expect(top.style.background).toBe(probe.style.background);
  });

  it('composites by opacity', () => {
    expect(compositeHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(compositeHex('#123456', '#ffffff', 1)).toBe('#123456');
  });
});

describe('modelled powder view', () => {
  it('steps by depth, with missing kept apart from none', () => {
    expect([0, 4.9, 5, 15, 29, 30, 50, 120].map(depthStep)).toEqual([0, 0, 1, 2, 2, 3, 4, 4]);
    expect(depthStep(null)).toBe(-1);
    expect(depthStepLabels()).toHaveLength(5);
    expect(depthStepLabels()[1]).toMatch(/^5 to 15\s?cm$/);
  });
  it('colours the table by depth, not score', () => {
    const lut = buildZoneLut([cell('top', 'N', 95, 2), cell('mid', 'N', 5, 80), cell('base', 'N', 50, null)], 'depth');
    const at = (code: number) => `#${[...lut.slice(code * 4, code * 4 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    expect(at(zoneCode('top', 'N'))).toBe(MAP_RAMP[0]);
    expect(at(zoneCode('mid', 'N'))).toBe(MAP_RAMP[4]);
    expect(MAP_RAMP).not.toContain(at(zoneCode('base', 'N')));
  });
});

describe('a day with no snow data', () => {
  it('leaves those patches grey, not on the scale', () => {
    const lut = buildZoneLut([cell('top', 'N', 0, null, 'unknown')], 'score');
    const k = zoneCode('top', 'N') * 4;
    expect(`#${[...lut.slice(k, k + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`).toBe(mapNoValue());
  });
});

describe('tap card words', () => {
  it('gives place, height, score and modelled powder', () => {
    expect(patchText({ band: 'mid', aspect: 'NE' }, cell('mid', 'NE', 62), 1243)).toBe('Mid mountain, north-east facing, about 1,240\u00a0m. Score 62. Settled powder, very good. About 20\u00a0cm of modelled powder (15 to 30).');
    expect(patchText({ band: 'top', aspect: 'S' }, null, null)).toBe('Upper mountain, south facing. No score for this day.');
    expect(aboutHeight(1066)).toBe('about 1,070\u00a0m');
  });
  it('never writes missing powder as none, and never says snow depth', () => {
    expect(powderText(cell('mid', 'N', 1, null))).toBe('Modelled powder: not available.');
    expect(powderText(cell('mid', 'N', 1, 0))).toBe('No modelled powder here.');
    expect(powderText(cell('mid', 'N', 1, 20))).not.toMatch(/snow depth/i);
  });
});

describe('tap card words for a poor score', () => {
  it('keeps the scale word beside the class, so a 10 is never just "settled powder"', () => {
    expect(scoreText(cell('top', 'NE', 10))).toBe('Score 10. Settled powder, poor.');
    expect(scoreText(cell('top', 'NE', 4, 0, 'firm'))).toBe('Score 4, no fresh snow.');
  });
  it('says off-piste terrain is not assessed', () => {
    expect(PATCH_NOTE).toBe('This describes the whole patch, not this exact spot. Off-piste terrain is not assessed.');
    expect(TOUR_NOTE).toBe('A look round the mountain, not a route. Colours are for marked height bands and facings; off-piste terrain is not assessed.');
  });
});

describe('wind line', () => {
  const hourly = { time: ['2026-12-23T13:00+09:00', '2026-12-23T14:00+09:00'], bands: { top: { wind_dir_deg: [270, null], wind_kmh: [40, 10] } } } as unknown as Hourly;
  it('reads the hour on the slider, rounding down, and says when there is none', () => {
    expect(windText(windAt(hourly, '2026-12-23', 13 * 60 + 30), 13 * 60 + 30)).toBe('Model wind, upper mountain, 13:00: from the west, 40\u00a0km/h');
    expect(windAt(hourly, '2026-12-23', 14 * 60)).toBeNull();
    expect(windAt(hourly, '2026-12-24', 13 * 60)).toBeNull();
    expect(windText(null, 14 * 60)).toBe('Model wind, upper mountain, 14:00: not available');
    expect(windText({ dirDeg: 350, kmh: 5 }, 0)).toContain('from the north,');
  });
  it('turns the arrow with the map, wrapping round', () => {
    expect(windArrowAngle(270, 0)).toBe(270);
    expect(windArrowAngle(10, 30)).toBe(340);
    expect(windArrowAngle(350, -20)).toBe(10);
  });
});

describe('show me round', () => {
  const patch = (band: Cell['band'], aspect: Cell['aspect'], share: number) => ({ band, aspect, share, center: [140, 43] as [number, number], clear: 10, span: 20 });
  const cells = [cell('top', 'N', 78), cell('top', 'W', 99), cell('mid', 'E', 10, 0, 'firm'), cell('base', 'S', 41)];
  const all = [patch('top', 'N', 0.2), patch('mid', 'NE', 0.05), patch('mid', 'E', 0.2), patch('base', 'SE', 0.15), patch('base', 'S', 0.2), patch('top', 'W', 0.12), patch('mid', 'W', 0.06), patch('top', 'NW', 0.02)];

  it('goes clockwise from north over the facings with real ground, at more than one height', () => {
    const stops = tourStops(all, cells, 14);
    // North-east (5 percent) and north-west (2 percent) are too small to visit.
    expect(stops.map((x) => x.aspect)).toEqual(['N', 'E', 'SE', 'S', 'W']);
    expect(new Set(stops.map((x) => x.band)).size).toBeGreaterThanOrEqual(2);
    expect(stops.map((x) => x.bearing)).toEqual([180, 270, 315, 0, 90]);
    expect(stops[0]?.caption).toBe('Upper mountain, north-facing ground: snow score 78, very good');
    expect(stops[1]?.caption).toBe('Mid mountain, east-facing ground: snow score 10, no fresh snow');
    expect(stops[2]?.caption).toBe('Lower mountain, south-east-facing ground: no score');
  });

  it('never changes its views or their order with the scores', () => {
    const better = cells.map((c) => ({ ...c, score: 100 - c.score }));
    expect(tourStops(all, better, 14).map((x) => `${x.band}/${x.aspect}`)).toEqual(tourStops(all, cells, 14).map((x) => `${x.band}/${x.aspect}`));
  });

  it('adds other heights when few facings have ground, and has nothing to show without ground', () => {
    const stops = tourStops([patch('top', 'N', 0.3), patch('mid', 'N', 0.3), patch('mid', 'S', 0.2), patch('base', 'S', 0.2)], cells, 14);
    expect(stops.map((x) => `${x.band}/${x.aspect}`)).toEqual(['top/N', 'mid/N', 'mid/S', 'base/S']);
    expect(tourStops([], cells, 14)).toEqual([]);
  });

  it('aims at the largest connected part, never at the empty ground between two parts, and skips specks', () => {
    const width = 40;
    const height = 12;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const fill = (x0: number, x1: number, y0: number, y1: number, code: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba.set([code, 0, 0, 255], (y * width + x) * 4);
    };
    fill(0, 9, 0, 9, zoneCode('top', 'N'));
    fill(28, 40, 0, 12, zoneCode('top', 'N'));
    fill(16, 18, 0, 2, zoneCode('mid', 'S'));
    const raster = { rgba, width, height, corners: [[10, 46], [11, 46], [11, 45], [10, 45]] as ImageCorners };
    const found = zoneTerrain(raster);
    const big = found.find((p) => p.aspect === 'N')!;
    expect(zoneAt(big.center[0], big.center[1], raster)).toEqual({ band: 'top', aspect: 'N' });
    expect(big.center[0]).toBeGreaterThan(10.7); // inside the larger, eastern part
    expect(big.clear).toBeGreaterThanOrEqual(TOUR_MIN_CLEAR);
    expect(found.find((p) => p.aspect === 'S')!.clear).toBeLessThan(TOUR_MIN_CLEAR);
    expect(tourPatches(found).map((p) => p.aspect)).toEqual(['N']);
  });

  it('reads each height and facing and its middle from the zone image', () => {
    const rgba = new Uint8ClampedArray(4 * 2 * 4);
    const set = (x: number, y: number, code: number) => rgba.set([code, 0, 0, 255], (y * 4 + x) * 4);
    set(0, 0, zoneCode('top', 'N'));
    set(1, 0, zoneCode('top', 'N'));
    set(3, 1, zoneCode('base', 'S'));
    const found = zoneTerrain({ rgba, width: 4, height: 2, corners: [[10, 46], [11, 46], [11, 45], [10, 45]] });
    expect(found.map((p) => `${p.band}/${p.aspect}`)).toEqual(['base/S', 'top/N']);
    expect(found[1]?.share).toBeCloseTo(2 / 3);
    expect(found[1]?.center[0]).toBeCloseTo(10.125);
    expect(found[1]?.center[1]).toBeCloseTo(45.75, 1);
  });
});

describe('play the week', () => {
  afterEach(() => vi.useRealTimers());
  it('advances about every 1.5 seconds and stops at the end or when told', () => {
    vi.useFakeTimers();
    let at = 0;
    const changes: boolean[] = [];
    const p = createPlayer(() => ++at < 3, (on) => changes.push(on));
    p.start();
    p.start();
    vi.advanceTimersByTime(PLAY_STEP_MS);
    expect(at).toBe(1);
    vi.advanceTimersByTime(PLAY_STEP_MS * 5);
    expect(at).toBe(3);
    expect(p.playing).toBe(false);
    expect(changes).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);
    p.start();
    p.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('labels each day from the clock at the resort, with how sure', () => {
    const days = ['2026-12-22', '2026-12-23', '2026-12-24'].map((date) => ({ date, cells: [], confidence: 'medium' as const }));
    // 20:00 UTC on the 22nd is already the 23rd in Japan.
    const labels = mapFrames(days, 'Asia/Tokyo', new Date('2026-12-22T20:00:00Z')).map((f) => f.label);
    expect(labels).toEqual(['Tue 22 Dec: past day, an archived forecast', 'Wed 23 Dec: today, forecast, fairly confident', 'Thu 24 Dec: forecast, fairly confident']);
  });
});

describe('lifts', () => {
  it('groups types and names them without saying whether they run', () => {
    expect(['gondola', 'cable_car', 'chair_lift', 't-bar', 'magic_carpet', null].map(liftKind)).toEqual(['cable', 'cable', 'chair', 'drag', 'drag', 'other']);
    expect(liftText('Ace', 'chair_lift')).toBe('Chairlift: Ace');
    expect(liftText('', 'platter')).toBe('Button lift (no name in the map data)');
  });
});

describe('camera limits', () => {
  it('leaves plenty of room round the resort', () => {
    const [w, s, e, n] = cameraLimits([140.6, 42.8, 140.7, 42.9], { lat: 0, lon: 0 });
    expect(w).toBeCloseTo(140.3);
    expect(e).toBeCloseTo(141.0);
    expect(s).toBeCloseTo(42.6);
    expect(n).toBeCloseTo(43.1);
    expect(cameraLimits(null, { lat: 45, lon: 6 })).toEqual([5.7, 44.8, 6.3, 45.2]);
  });
});

describe('DEM failover window', () => {
  it('needs three errors close together; old ones are forgotten', () => {
    let t = 0;
    const f = createDemFailover([DEM, DEM_FALLBACK], 'dem', () => t);
    for (let i = 0; i < 10; i++) {
      t += FAILOVER_WINDOW_MS;
      expect(f.onError('dem', 500)).toBeNull();
    }
    t += 1;
    expect(f.onError('dem', 500)).toBeNull();
    expect(f.onError('dem')).toBe(DEM_FALLBACK);
  });
  it('is not tripped by a few missing tiles, but a source that is all 404 still is', () => {
    const f = createDemFailover([DEM, DEM_FALLBACK], 'dem', () => 0);
    for (let i = 0; i < 11; i++) expect(f.onError('dem', 404)).toBeNull();
    expect(f.onError('dem', 404)).toBe(DEM_FALLBACK);
  });
});
