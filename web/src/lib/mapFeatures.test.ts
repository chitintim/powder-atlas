import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cell, Hourly } from '../data/types';
import { createDemFailover, FAILOVER_WINDOW_MS } from './demFailover';
import { DEM, DEM_FALLBACK } from '../config/sources';
import { liftKind, liftText } from './liftKinds';
import { createPlayer, mapFrames, PLAY_STEP_MS } from './mapFrames';
import { compositeHex, depthStep, depthStepLabels, MAP_LAND, MAP_RAMP, rampColour } from './mapRamp';
import { aboutHeight, patchText, powderText } from './mapReadout';
import { tourStops } from './mapTour';
import { windArrowAngle, windAt, windText } from './mapWind';
import { contrastRatio, SCORE_STEPS } from './scoreScale';
import { cameraLimits } from './terrainRuns';
import { ZONE_DEFAULT_OPACITY } from './zoneConstants';
import { buildZoneLut, zoneCode } from './zones';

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
  const tint = (top: string, land: string) => compositeHex(top, land, 0.4);
  // Land of the light and dark basemaps, plain and under the page's snow tint.
  const grounds = [MAP_LAND.light, tint('#e4e9ec', MAP_LAND.light), tint('#f6f8fb', MAP_LAND.light), MAP_LAND.dark, tint('#3b4a58', MAP_LAND.dark), tint('#53647a', MAP_LAND.dark)];

  // 1.2:1 is about the smallest step in lightness that reads as a different patch on a phone outdoors.
  it('every step stands off the ground and off its neighbour, on every ground, at the default opacity', () => {
    expect(MAP_RAMP).toHaveLength(SCORE_STEPS.length);
    for (const ground of grounds) {
      const drawn = MAP_RAMP.map((c) => compositeHex(c, ground, ZONE_DEFAULT_OPACITY));
      drawn.forEach((c, i) => {
        expect(contrastRatio(c, ground), `${MAP_RAMP[i]} on ${ground}`).toBeGreaterThanOrEqual(1.2);
        if (i > 0) expect(contrastRatio(c, drawn[i - 1] as string), `steps ${i - 1}/${i} on ${ground}`).toBeGreaterThanOrEqual(1.25);
      });
    }
  });

  it('keeps one meaning: a higher score is darker, and the lowest step is not snow white', () => {
    for (let i = 1; i < MAP_RAMP.length; i++) expect(contrastRatio(MAP_RAMP[i] as string, '#ffffff')).toBeGreaterThan(contrastRatio(MAP_RAMP[i - 1] as string, '#ffffff'));
    expect(contrastRatio(MAP_RAMP[0] as string, '#f6f8fb')).toBeGreaterThan(1.5);
    expect(rampColour(0)).toBe(MAP_RAMP[0]);
    expect(rampColour(100)).toBe(MAP_RAMP[4]);
    for (const c of ['#0b6670', '#6cc3c9', '#6a4c9c', '#b9a4e6']) expect(MAP_RAMP).not.toContain(c);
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

describe('tap card words', () => {
  it('gives place, height, score and modelled powder', () => {
    expect(patchText({ band: 'mid', aspect: 'NE' }, cell('mid', 'NE', 62), 1243)).toBe('Mid mountain, north-east facing, about 1,240\u00a0m. Score 62, very good. About 20\u00a0cm of modelled powder (15 to 30).');
    expect(patchText({ band: 'top', aspect: 'S' }, null, null)).toBe('Upper mountain, south facing. No score for this day.');
    expect(aboutHeight(1066)).toBe('about 1,070\u00a0m');
  });
  it('never writes missing powder as none, and never says snow depth', () => {
    expect(powderText(cell('mid', 'N', 1, null))).toBe('Modelled powder: not available.');
    expect(powderText(cell('mid', 'N', 1, 0))).toBe('No modelled powder here.');
    expect(powderText(cell('mid', 'N', 1, 20))).not.toMatch(/snow depth/i);
  });
});

describe('wind line', () => {
  const hourly = { time: ['2026-12-23T13:00+09:00', '2026-12-23T14:00+09:00'], bands: { top: { wind_dir_deg: [270, null], wind_kmh: [40, 10] } } } as unknown as Hourly;
  it('reads the hour on the slider, rounding down, and says when there is none', () => {
    expect(windText(windAt(hourly, '2026-12-23', 13 * 60 + 30))).toBe('Wind, upper mountain: from the west, 40\u00a0km/h');
    expect(windAt(hourly, '2026-12-23', 14 * 60)).toBeNull();
    expect(windAt(hourly, '2026-12-24', 13 * 60)).toBeNull();
    expect(windText(null)).toBe('Wind, upper mountain: not available');
    expect(windText({ dirDeg: 350, kmh: 5 })).toContain('from the north,');
  });
  it('turns the arrow with the map, wrapping round', () => {
    expect(windArrowAngle(270, 0)).toBe(270);
    expect(windArrowAngle(10, 30)).toBe(340);
    expect(windArrowAngle(350, -20)).toBe(10);
  });
});

describe('show me round', () => {
  it('goes N, E, S, W on the upper mountain in a fixed order, camera on the side it looks at', () => {
    const stops = tourStops([cell('top', 'N', 78), cell('top', 'W', 99), cell('top', 'S', 10, 0, 'firm')]);
    expect(stops.map((x) => x.aspect)).toEqual(['N', 'E', 'S', 'W']);
    expect(stops.map((x) => x.bearing)).toEqual([180, 270, 0, 90]);
    expect(stops[0]?.caption).toBe('Upper mountain, north-facing: 78, very good');
    expect(stops[1]?.caption).toBe('Upper mountain, east-facing: no score');
    expect(stops[2]?.caption).toBe('Upper mountain, south-facing: 10, no fresh snow');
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
