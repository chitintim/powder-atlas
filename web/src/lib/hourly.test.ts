/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BandKey, Hourly, ResortFile } from '../data/types';
import { validateResortFile } from '../data/validate';
import { rawSample, sampleResort } from '../testing/sampleFixtures';
import { buildSteps, dayTotals, dayWindow, round50, stepRange, summariseDay } from './hourly';
import { reloadPrefs } from './prefs';

const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i;

/** Two days of hourly data, hour-ending labels, with values chosen so the sums are easy to check. */
function fake(opts: { snow?: (label: string) => number; freezing?: number; wind?: number } = {}): Hourly {
  const time: string[] = [];
  for (let d = 0; d < 3; d++) for (let hr = 1; hr <= 24; hr++) time.push(hr === 24 ? `2026-12-${String(21 + d + 1).padStart(2, '0')}T00:00+01:00` : `2026-12-${21 + d}T${String(hr).padStart(2, '0')}:00+01:00`);
  const band = (): Hourly['bands'][BandKey] => ({
    temp_c: time.map(() => -3),
    wet_bulb_c: time.map(() => -4),
    snowfall_cm: time.map((t) => (opts.snow ? opts.snow(t) : 0)),
    rain_mm: time.map(() => 0),
    wind_kmh: time.map(() => opts.wind ?? 10),
    wind_dir_deg: time.map(() => 270),
    new_snow_density_kg_m3: time.map(() => 80),
  });
  return { time, freezing_level_m: time.map(() => opts.freezing ?? 800), cloud_cover_pct: time.map(() => 50), bands: { base: band(), mid: band(), top: band() } };
}
const BANDS = [
  { key: 'base' as const, elevation_m: 1200 },
  { key: 'mid' as const, elevation_m: 2200 },
  { key: 'top' as const, elevation_m: 3200 },
];

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('dayWindow', () => {
  it('is the 24 hours to 09:00 plus the lift hours to 16:00: labels D-1 10:00 to D 16:00', () => {
    const h = fake();
    const w = dayWindow(h, '2026-12-22');
    expect(w).not.toBeNull();
    expect(w?.indices).toHaveLength(31);
    expect(h.time[w?.indices[0] as number]).toBe('2026-12-21T10:00+01:00');
    expect(h.time[w?.indices[23] as number]).toBe('2026-12-22T09:00+01:00');
    expect(h.time[w?.indices[30] as number]).toBe('2026-12-22T16:00+01:00');
    expect(w?.offsets[0]).toBe(0);
    expect(w?.offsets[30]).toBe(30);
    expect(w?.overnightCount).toBe(24);
  });
  it('is null when the series does not reach the day, or has fewer than 22 overnight hours', () => {
    const h = fake();
    expect(dayWindow(h, '2026-12-30')).toBeNull();
    expect(dayWindow(h, '2026-12-21')).toBeNull(); // starts 01:00 on the 21st: the overnight hours before it are missing
    expect(dayWindow(h, 'nope')).toBeNull();
  });
});

describe('dayTotals', () => {
  it('splits snow at 09:00 the way the daily numbers do', () => {
    // 1 cm in the hour ending 09:00 on the 22nd (counts overnight), 2 cm in the hour ending 10:00 (lift), 4 cm ending 17:00 (outside).
    const h = fake({ snow: (t) => (t.startsWith('2026-12-22T09:00') ? 1 : t.startsWith('2026-12-22T10:00') ? 2 : t.startsWith('2026-12-22T17:00') ? 4 : 0) });
    const t = dayTotals(h, '2026-12-22', 'mid');
    expect(t?.overnightSnowCm).toBe(1);
    expect(t?.liftSnowCm).toBe(2);
  });
});

describe('buildSteps', () => {
  it('cuts 31 hours into 11 steps of 3 (the last one hour), clock ranges starting at 09', () => {
    const steps = buildSteps(fake(), '2026-12-22', 'mid', 3);
    expect(steps).toHaveLength(11);
    expect(stepRange(steps[0] as never)).toBe('09–12');
    expect(stepRange(steps[7] as never)).toBe('06–09');
    expect(stepRange(steps[10] as never)).toBe('15–16');
    expect(steps.map((s) => s.lift)).toEqual([false, false, false, false, false, false, false, false, true, true, true]);
    expect(steps[0]?.dayBefore).toBe(true);
    expect(steps[5]?.dayBefore).toBe(false); // 00-03 is on the date itself
  });
  it('gives one step per hour at 1 h and keeps the sums', () => {
    const h = fake({ snow: () => 0.5 });
    const one = buildSteps(h, '2026-12-22', 'mid', 1);
    const three = buildSteps(h, '2026-12-22', 'mid', 3);
    expect(one).toHaveLength(31);
    const total = (a: typeof one) => a.reduce((x, s) => x + (s.snowCm ?? 0), 0);
    expect(total(one)).toBeCloseTo(15.5);
    expect(total(three)).toBeCloseTo(15.5);
  });
  it('takes the strongest wind of a step with its direction, and means for temperature', () => {
    const h = fake();
    const w = dayWindow(h, '2026-12-22');
    const i = w?.indices[1] as number;
    h.bands.mid.wind_kmh[i] = 40;
    h.bands.mid.wind_dir_deg[i] = 90;
    const first = buildSteps(h, '2026-12-22', 'mid', 3)[0];
    expect(first?.windKmh).toBe(40);
    expect(first?.windDirDeg).toBe(90);
    expect(first?.tempC).toBe(-3);
  });
});

describe('summariseDay', () => {
  it('says when it snows, how much, the freezing level against the heights, and the wind', () => {
    // 2 cm per hour in the hours ending 03:00 to 08:00 on the 22nd: snow from about 02:00 to 08:00, 12 cm by 09:00.
    const h = fake({ snow: (t) => (t.startsWith('2026-12-22') && Number(t.slice(11, 13)) >= 3 && Number(t.slice(11, 13)) <= 8 ? 2 : 0), wind: 60 });
    const text = (summariseDay(h, '2026-12-22', BANDS, { kind: 'forecast' }) as string).replace(/\u00a0/g, ' ');
    expect(text).toContain('Snow from about 02:00 to 08:00');
    expect(text).toContain('about 12 cm by 09:00');
    expect(text).toContain('an estimate');
    expect(text).toContain('The freezing level stays below the lower mountain');
    expect(text).toMatch(/Wind reaches 60 km\/h from the W on the upper mountain in lift hours/);
    expect(text).not.toMatch(BANNED);
  });
  it('quotes the published daily figure and marks a forecast, and never says it fell', () => {
    const file = sampleResort('kiroro');
    const all = file.days.flatMap((d) => (['past', 'forecast'] as const).map((kind) => summariseDay(file.hourly, d.date, file.bands, { kind, dailyNewSnowCm: 12 }) ?? ''));
    expect(all.join(' ')).not.toMatch(/\bfell\b|last 24 h/);
    for (const t of all.filter((x) => /by 09:00/.test(x))) expect(t).toMatch(/12\scm new by 09:00(, forecast)?/);
    expect(all.some((x) => x.includes('new by 09:00, forecast'))).toBe(true);
  });
  it('says so when it does not snow, and uses past tense for past days', () => {
    const h = fake();
    expect(summariseDay(h, '2026-12-22', BANDS, { kind: 'forecast' })).toContain('Little or no snow is expected.');
    const past = summariseDay(h, '2026-12-22', BANDS, { kind: 'past' }) as string;
    expect(past).toContain('The archived forecast has little or no snow (an estimate).');
    expect(past).toContain('stayed below the lower mountain');
    expect(past).toContain('Wind was light');
  });
  it('describes a freezing level that crosses the heights, rounded to 50 m', () => {
    const h = fake({ freezing: 1620 });
    const text = (summariseDay(h, '2026-12-22', BANDS, {}) as string).replace(/\u00a0/g, ' ');
    expect(text).toContain('sits near 1600 m (an estimate), so rain is possible as high as 1600 m');
    const hi = fake({ freezing: 3500 });
    expect(summariseDay(hi, '2026-12-22', BANDS, {})).toContain('above the upper mountain');
  });
  it('marks snow that comes and goes, and snow only in lift hours', () => {
    const h = fake({ snow: (t) => (t === '2026-12-22T03:00+01:00' || t === '2026-12-22T07:00+01:00' ? 1 : 0) });
    expect(summariseDay(h, '2026-12-22', BANDS, {})).toContain('on and off from about 02:00 to 07:00');
    const lift = fake({ snow: (t) => (t.startsWith('2026-12-22T1') && Number(t.slice(11, 13)) <= 13 ? 1 : 0) });
    expect(summariseDay(lift, '2026-12-22', BANDS, {})).toContain('while the lifts run');
  });
  it('is null when the hourly data does not reach the day', () => {
    expect(summariseDay(fake(), '2027-01-30', BANDS, {})).toBeNull();
  });
  it('round() helper: heights to 50 m', () => {
    expect(round50(1232)).toBe(1250);
    expect(round50(1210)).toBe(1200);
  });
});

function real(id: string): ResortFile | null {
  const path = `${process.cwd()}/public/data/resorts/${id}.json`;
  return existsSync(path) ? validateResortFile(JSON.parse(readFileSync(path, 'utf8'))) : null;
}

function agree(file: ResortFile, tolerance: number): { checked: number; worst: number } {
  let checked = 0;
  let worst = 0;
  for (const day of file.days) {
    for (const bs of day.bands_summary) {
      const t = dayTotals(file.hourly, day.date, bs.band);
      if (!t) continue;
      checked++;
      worst = Math.max(worst, Math.abs(t.overnightSnowCm - (bs.new_snow_24h_cm ?? 0)), Math.abs(t.liftSnowCm - (bs.refill_lift_hours_cm ?? 0)));
    }
  }
  expect(worst).toBeLessThanOrEqual(tolerance);
  return { checked, worst };
}

describe('hourly sums agree with the daily numbers', () => {
  it('on the real chamonix file when it is present (within rounding of the hourly values)', () => {
    const file = real('chamonix');
    if (!file) return; // data/ is git-ignored: only a developer's machine has it
    expect(agree(file, 1).checked).toBeGreaterThan(20);
  });
  it('on the sample files, summaries for every day avoid the avalanche words', () => {
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      const file = sampleResort(id);
      for (const day of file.days) {
        const text = summariseDay(file.hourly, day.date, file.bands, { kind: day.kind });
        if (text) expect(text).not.toMatch(BANNED);
      }
    }
    expect(rawSample('resorts/kiroro.json')).toBeTruthy();
  });
});
