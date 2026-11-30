import { describe, expect, it } from 'vitest';
import {
  clockText,
  defaultSunMinutes,
  hillshadeLight,
  incidenceCosine,
  litAspects,
  localClock,
  localToInstant,
  solarPosition,
  sunDescription,
  SUN_TIMES,
} from './solar';

const near = (a: number, b: number, tol = 1) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('solarPosition', () => {
  it('Sapporo area, winter solstice, noon JST: low sun a little west of south', () => {
    const sun = solarPosition(new Date('2026-12-21T03:00:00Z'), 43.06, 141.0);
    near(sun.elevation, 23.3);
    near(sun.azimuth, 186.6);
  });
  it('equinox noon at the equator: sun overhead', () => {
    // 2026-03-20 12:07 UTC is solar noon at longitude 0 (equation of time is about -7 min), a few hours before the equinox itself.
    const sun = solarPosition(new Date('2026-03-20T12:07:00Z'), 0, 0);
    expect(sun.elevation).toBeGreaterThan(89);
  });
  it('Tropic of Cancer, June solstice noon: sun overhead', () => {
    const sun = solarPosition(new Date('2026-06-21T11:58:00Z'), 23.44, 0);
    expect(sun.elevation).toBeGreaterThan(88.5);
  });
  it('Val d’Isere, December solstice at solar noon: 21.6 degrees, due south', () => {
    const sun = solarPosition(new Date('2026-12-21T11:30:00Z'), 45.45, 6.98);
    near(sun.elevation, 90 - 45.45 - 23.44);
    near(sun.azimuth, 180, 2);
  });
  it('is below the horizon at local midnight, and the sun is east in the morning, west in the afternoon', () => {
    expect(solarPosition(new Date('2026-12-21T15:00:00Z'), 43.06, 141.0).elevation).toBeLessThan(0);
    const am = solarPosition(localToInstant('2026-12-21', 9 * 60, 'Asia/Tokyo'), 43.06, 141.0);
    const pm = solarPosition(localToInstant('2026-12-21', 15 * 60, 'Asia/Tokyo'), 43.06, 141.0);
    expect(am.azimuth).toBeLessThan(180);
    expect(pm.azimuth).toBeGreaterThan(180);
  });
  it('azimuth is always 0 to 360', () => {
    for (let h = 0; h < 24; h++) {
      const a = solarPosition(new Date(Date.UTC(2026, 5, 21, h)), 46, 7).azimuth;
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(360);
    }
  });
});

describe('litAspects', () => {
  it('sun due south at 20 degrees: east through west via south are lit on a 30 degree slope', () => {
    expect(litAspects({ azimuth: 180, elevation: 20 })).toEqual(['E', 'SE', 'S', 'SW', 'W']);
  });
  it('low sun in the north (midnight-sun side): north-facing slopes lit, south not', () => {
    expect(litAspects({ azimuth: 0, elevation: 20 })).toEqual(['N', 'NE', 'E', 'W', 'NW']);
  });
  it('a high sun lights every aspect', () => {
    expect(litAspects({ azimuth: 180, elevation: 80 })).toHaveLength(8);
  });
  it('nothing is lit when the sun is below the horizon', () => {
    expect(litAspects({ azimuth: 180, elevation: -3 })).toEqual([]);
    expect(litAspects({ azimuth: 180, elevation: 0 })).toEqual([]);
  });
  it('a steeper slope facing away is shaded sooner', () => {
    const sun = { azimuth: 180, elevation: 30 };
    expect(incidenceCosine(sun, 0, 40)).toBeLessThan(incidenceCosine(sun, 0, 20));
    // A slope facing the sun squarely: sun 60 degrees up, slope tilted 30 degrees toward it.
    expect(incidenceCosine({ azimuth: 180, elevation: 60 }, 180, 30)).toBeCloseTo(1, 5);
  });
});

describe('local time', () => {
  it('converts wall-clock time to an instant in the zone', () => {
    expect(localToInstant('2026-12-21', 12 * 60, 'Asia/Tokyo').toISOString()).toBe('2026-12-21T03:00:00.000Z');
    expect(localToInstant('2026-12-21', 9 * 60, 'Europe/Paris').toISOString()).toBe('2026-12-21T08:00:00.000Z');
    expect(localToInstant('2026-07-01', 9 * 60, 'Europe/Paris').toISOString()).toBe('2026-07-01T07:00:00.000Z');
    expect(localToInstant('2026-12-21', 10 * 60 + 30, 'America/Denver').toISOString()).toBe('2026-12-21T17:30:00.000Z');
  });
  it('reads the local date and minutes of an instant', () => {
    expect(localClock(new Date('2026-11-29T16:30:00Z'), 'Asia/Tokyo')).toEqual({ date: '2026-11-30', minutes: 60 + 30 });
    expect(localClock(new Date('2026-11-30T23:30:00Z'), 'Europe/Paris')).toEqual({ date: '2026-12-01', minutes: 30 });
  });
  it('the slider runs 07:00 to 18:00 in 30 minute steps', () => {
    expect(SUN_TIMES[0]).toBe(420);
    expect(SUN_TIMES.at(-1)).toBe(1080);
    expect(SUN_TIMES).toHaveLength(23);
    expect(clockText(630)).toBe('10:30');
    expect(clockText(420)).toBe('07:00');
  });
  it('defaults to 10:00, or to now (rounded and kept in range) on today’s date', () => {
    const tz = 'Asia/Tokyo';
    expect(defaultSunMinutes('2026-12-02', new Date('2026-11-30T01:20:00Z'), tz)).toBe(600);
    expect(defaultSunMinutes('2026-11-30', new Date('2026-11-30T01:20:00Z'), tz)).toBe(630); // 10:20 -> 10:30
    expect(defaultSunMinutes('2026-11-30', new Date('2026-11-29T20:00:00Z'), tz)).toBe(420); // 05:00 -> 07:00
    expect(defaultSunMinutes('2026-11-30', new Date('2026-11-30T12:00:00Z'), tz)).toBe(1080); // 21:00 -> 18:00
  });
});

describe('text and light helpers', () => {
  it('says when the sun is below the horizon', () => {
    expect(sunDescription({ azimuth: 100.4, elevation: -4 })).toContain('below the horizon');
    expect(sunDescription({ azimuth: 100.4, elevation: 12.2 })).toBe('Sun azimuth 100°, elevation 12°.');
  });
  it('hillshade light is the sun, clamped to the style range', () => {
    expect(hillshadeLight({ azimuth: 186.6, elevation: 23.3 })).toEqual({ direction: 187, altitude: 23 });
    expect(hillshadeLight({ azimuth: 359.7, elevation: -5 })).toEqual({ direction: 0, altitude: 0 });
  });
});
