import { describe, expect, it } from 'vitest';
import type { Hourly } from '../data/types';
import { dayGlanceBlock } from '../views/dayGlance';
import { dayGlance, type GlanceInput } from './dayGlance';
import { setPrefs } from './prefs';

const D = '2026-12-26';
const times = (): string[] => {
  const out: string[] = [];
  for (let h = -15; h <= 24; h++) out.push(new Date(Date.parse(`${D}T00:00:00Z`) + h * 3_600_000).toISOString().slice(0, 16) + '+09:00');
  return out;
};
type At = (hour: number) => number | null;
interface Over { snow?: At; rain?: At; temp?: At; wind?: At; cloud?: At; freezing?: At }

/** `hour` is counted from 00:00 of the day; negative is the evening before. */
function hourly(o: Over = {}): Hourly {
  const time = times();
  const hours = time.map((_, i) => i - 15);
  const series = (f: At | undefined, fallback: number): (number | null)[] => hours.map((h) => (f ? f(h) : fallback));
  const band = { snowfall_cm: series(o.snow, 0), rain_mm: series(o.rain, 0), temp_c: series(o.temp, -8), wind_kmh: series(o.wind, 10), wind_dir_deg: hours.map(() => 270) };
  return { time, freezing_level_m: series(o.freezing, 0), cloud_cover_pct: series(o.cloud, 50), bands: { base: band, mid: band, top: band } } as unknown as Hourly;
}
const run = (o: Over = {}, over: Partial<GlanceInput> = {}) => dayGlance({ hourly: hourly(o), date: D, band: 'mid', elevations: { base: 500, mid: 900, top: 1400 }, past: false, newCm: 12, ...over })!;
const flat = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ');

describe('dayGlance', () => {
  it('has the daily figure and three parts of the lift hours, no hour in two of them', () => {
    // One centimetre per hour ending 10:00 to 18:00; a lot outside those hours, which belongs to no part.
    const g = run({ snow: (h) => (h >= 10 && h <= 18 ? 1 : 100) });
    expect(g.parts.map((p) => [p.label, p.hours, p.snowCm])).toEqual([['Morning', '09:00 to 12:00', 3], ['Midday', '12:00 to 15:00', 3], ['Afternoon', '15:00 to 18:00', 3]]);
  });
  it('shows the published figure in the first tile, never a re-sum, with the note under the strip', () => {
    const block = dayGlanceBlock(run({ snow: () => 5 }, { newCm: 12.4 }));
    const tiles = [...block.querySelectorAll('.glance-part')].map((t) => flat(t.textContent));
    expect(tiles).toHaveLength(4);
    expect(tiles[0]).toBe('New by 09:0024 hours12 cm');
    expect(tiles[1]).toContain('Morning09:00 to 12:00');
    expect(flat(block.textContent)).toContain('"New by 09:00" is the day’s headline snow figure. Snow after 09:00 counts towards the next day’s figure.');
    expect(flat(dayGlanceBlock(run({}, { newCm: null })).querySelector('[data-part="new"]')?.textContent)).toContain('not available');
  });
  it('starts the sentence from the first tile', () => {
    expect(flat(run({ cloud: () => 10 }).sentence)).toBe('12 cm new by 09:00, then dry and clear.');
    expect(run({}, { newCm: 0 }).sentence).toMatch(/^No new snow by 09:00, then /);
    expect(run({}, { newCm: null }).sentence).toMatch(/^New snow by 09:00 is not available, then /);
  });
  it('snow in the morning only, clearing later', () => {
    const g = run({ snow: (h) => (h <= 12 ? 1 : 0), cloud: (h) => (h <= 15 ? 90 : 5) });
    expect(flat(g.sentence)).toBe('12 cm new by 09:00, then snow in the morning, clearing by the afternoon.');
    expect(run({ snow: (h) => (h <= 12 ? 1 : 0) }).sentence).toContain(', little or none later.');
  });
  it('never says "clearing" from the cloud while anything still falls', () => {
    for (const later of [{ snow: (h: number) => (h >= 16 ? 0.2 : h <= 12 ? 1 : 0) }, { snow: (h: number) => (h <= 12 ? 1 : 0), rain: (h: number) => (h >= 16 ? 1 : 0) }]) {
      expect(run({ ...later, cloud: (h) => (h <= 12 ? 90 : 5) }).sentence).not.toContain('clearing');
    }
    expect(run({ snow: (h) => (h >= 16 ? 0.1 : 0), cloud: (h) => (h <= 12 ? 90 : 5) }).sentence).toContain('then little or no snow.');
  });
  it('all-day snow', () => {
    expect(flat(run({ snow: () => 1 }).sentence)).toBe('12 cm new by 09:00, then snow all day.');
  });
  it('dry and clear, dry under cloud, mostly cloudy', () => {
    expect(run({ cloud: () => 95 }).sentence).toContain('then dry and cloudy.');
    expect(run({ cloud: (h) => (h <= 15 ? 95 : 50) }).sentence).toContain('then dry, mostly cloudy.');
    expect(run({ cloud: () => 30 }).parts[0]!.cloud).toBe('some cloud');
    expect(run({ cloud: () => 70 }).parts[0]!.cloud).toBe('cloudy');
    expect(run({ cloud: () => 29 }).parts[0]!.cloud).toBe('clear');
  });
  it('wind building in the afternoon, and strong from 40 km/h', () => {
    const g = run({ wind: (h) => (h >= 16 ? 55 : 10) });
    expect(g.sentence).toContain('Wind builds in the afternoon.');
    expect(g.windyInLiftHours).toBe(true);
    expect(flat(dayGlanceBlock(g).textContent)).toContain('Strong wind can affect exposed lifts (rule of thumb).');
    expect(run({ wind: () => 39 }).windyInLiftHours).toBe(false);
    expect(run({ wind: () => 50 }).sentence).toContain('Strong wind on top all day.');
  });
  it('gives the rain line only inside the mountain’s height range, and mentions rain', () => {
    expect(run({ freezing: () => 1100, snow: () => 1 }).parts[1]!.rainLineM).toBe(1100);
    // Nothing falls: no rain line.
    expect(run({ freezing: () => 1100 }).parts[1]!.rainLineM).toBeNull();
    expect(run({ freezing: () => 200 }).parts[1]!.rainLineM).toBeNull();
    expect(run({ freezing: () => 2000 }).parts[1]!.rainLineM).toBeNull();
    expect(run({ rain: (h) => (h >= 10 && h <= 12 ? 1 : 0) }).sentence).toContain('Rain is forecast in the morning.');
    expect(run({ rain: () => 1 }).sentence).not.toContain('dry');
  });
  it('a missing hour is "not available", never "no snow" or dry', () => {
    const g = run({ snow: (h) => (h >= 13 && h <= 15 ? null : 0) });
    expect(g.parts[1]!.snowCm).toBeNull();
    expect(flat(dayGlanceBlock(g).querySelector('[data-part="midday"]')?.textContent)).toContain('snow not available');
    expect(g.sentence).toContain('then no snow in the hours we have.');
    expect(run({ snow: () => null }).sentence).toContain('then daytime snow figures are not available.');
    expect(dayGlance({ hourly: hourly(), date: '2027-02-01', band: 'mid', elevations: { base: 0, mid: 1, top: 2 }, past: false, newCm: 0 })).toBeNull();
  });
  it('past days say was', () => {
    expect(run({}, { past: true }).sentence).toMatch(/^The model’s picture was: 12\scm new by 09:00, then /);
    expect(run({ wind: (h) => (h >= 16 ? 55 : 10) }, { past: true }).sentence).toContain('Wind built in the afternoon.');
  });
  it('follows inches and °F', () => {
    setPrefs({ units: { snow: 'in', temp: 'f' } });
    const t = flat(dayGlanceBlock(run({ snow: (h) => (h <= 12 ? 1 : 0) })).textContent);
    expect(t).toMatch(/[\d.]+ in snow/);
    expect(t).toContain('°F');
    expect(t).not.toMatch(/\d cm/);
    setPrefs({ units: { snow: 'cm', temp: 'c' } });
  });
  it('says nothing about lifts opening, a best time, or avalanches', () => {
    const t = flat(dayGlanceBlock(run({ snow: () => 2, wind: () => 80, temp: () => -25 })).textContent);
    expect(t).toContain('very cold on the upper mountain');
    expect(t).not.toMatch(/\b(open|closed|best|safe|avalanche|score)\b/i);
  });
});
