import { describe, expect, it } from 'vitest';
import type { IndexResort, OutlookDay, ProbabilityIndex } from '../../data/types';
import { DEFAULT_BUFFERS, flightAssumption } from './assumptions';
import { computeTrip, groupByCoverage, scoreDays } from './ranking';
import { docRules, FIXTURE } from './testFixtures';

function day(date: string, best_score: number, confidence: 'low' | 'medium' | 'high' = 'medium'): OutlookDay {
  return { date, kind: 'forecast', best_score, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: 10, headline: 'x', confidence };
}
function resort(id: string, region: string, outlook: OutlookDay[], name = id): IndexResort {
  return { id, name, name_local: null, country: 'FR', region, timezone: 'Europe/Paris', lat: 45, lon: 6, elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook };
}
const prob = (id: string, rows: Record<string, number>): ProbabilityIndex => ({
  schema_version: 1, generated_at: '', model: 'm', band: 'mid', note: '',
  resorts: { [id]: Object.entries(rows).map(([date, p]) => ({ date, p_powder_day: p, p_ge_15cm: p, n_members: 51 })) },
});

describe('reachable powder ranking', () => {
  const rules = docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS }, earliestDeparture: '2026-12-04T18:00' });
  const index = {
    resorts: [
      resort('chamonix', 'french-alps', [day('2026-12-05', 70), day('2026-12-06', 40, 'low')], 'Chamonix'),
      resort('tarentaise-point', 'french-alps', [day('2026-12-05', 55), day('2026-12-06', 55)], 'Tarentaise Point'),
    ],
  };

  it('means, minimum, scores by day, low-confidence count; sorted by mean', () => {
    const m = computeTrip(rules, FIXTURE, index, null);
    const names = m.fits.map((f) => f.name);
    expect(names.slice(0, 2)).toEqual(['Chamonix', 'Tarentaise Point']); // 55 against 55: tied, by name
    const cham = m.fits.find((f) => f.name === 'Chamonix')!;
    expect(cham.days.map((d) => d.score)).toEqual([70, 40]);
    expect(cham.mean).toBe(55);
    expect(cham.min).toBe(40);
    expect(cham.lowConfidenceDays).toBe(1);
  });

  it('equal means are tied and listed by name', () => {
    // A late deadline gives every resort real daytime on the way home, so only the means decide.
    const late = { ...rules, latestReturn: '2026-12-08T23:00' };
    const dates = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'];
    const flat = { resorts: [resort('chamonix', 'french-alps', dates.map((d) => day(d, 55)), 'Chamonix'), resort('tarentaise-point', 'french-alps', dates.map((d) => day(d, 55)), 'Tarentaise Point')] };
    const m = computeTrip(late, FIXTURE, flat, null);
    const group = groupByCoverage(m.fits).find((g) => g.coverage === 'all')!;
    expect(group.items.map((i) => i.name).slice(0, 2)).toEqual(['Chamonix', 'Tarentaise Point']);
    expect(group.items[0]?.tiedWithPrevious).toBe(false);
    expect(group.items[1]?.tiedWithPrevious).toBe(true);
  });

  it('a ski day beyond the forecast horizon has no score and is never extrapolated', () => {
    const days = scoreDays(['2026-12-05', '2026-12-12'], resort('chamonix', 'french-alps', [day('2026-12-05', 70)]), null);
    expect(days[0]).toMatchObject({ status: 'scored', score: 70 });
    expect(days[1]).toMatchObject({ status: 'beyond-horizon', score: null });
    const m = computeTrip({ ...rules, latestReturn: '2026-12-14T08:00' }, FIXTURE, { resorts: [resort('chamonix', 'french-alps', [day('2026-12-05', 70), day('2026-12-06', 50)], 'Chamonix')] }, null);
    const c = m.fits.find((f) => f.name === 'Chamonix')!;
    expect(c.days.length).toBeGreaterThan(4);
    expect(c.scoredDays).toBe(2);
    expect(c.mean).toBe(60);
    expect(c.days.filter((d) => d.status === 'beyond-horizon').length).toBe(c.days.length - 2);
  });

  it('no forecast at all: the resorts still fit, without scores; names come from the ids', () => {
    const m = computeTrip(rules, FIXTURE, null, null);
    expect(m.hasForecast).toBe(false);
    const c = m.fits.find((f) => f.plan.id === 'chamonix')!;
    expect(c.name).toBe('Chamonix');
    expect(c.mean).toBeNull();
    expect(c.days.every((d) => d.status === 'no-data')).toBe(true);
  });

  it('the powder-day share is the file’s raw share, and no entry is not the same as a small one', () => {
    const r = resort('chamonix', 'french-alps', [day('2026-12-05', 70), day('2026-12-06', 40)]);
    const days = scoreDays(['2026-12-05', '2026-12-06'], r, prob('chamonix', { '2026-12-05': 0.27, '2026-12-06': 0.01 }));
    expect(days[0]?.share).toBe(0.27);
    expect(days[1]?.share).toBe(0.01);
    const none = scoreDays(['2026-12-05'], r, prob('chamonix', {}));
    expect(none[0]?.share).toBeNull();
  });

  it('resorts that do not fit carry their reason', () => {
    const m = computeTrip(rules, FIXTURE, index, null);
    const far = m.doesNotFit.find((e) => e.id === 'far');
    expect(far?.reason).toMatch(/longer than your limit/);
    expect(m.doesNotFit.map((e) => e.id)).toContain('pass-only');
  });
});

describe('ranking by coverage, ties and daylight', () => {
  const rules = docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS }, earliestDeparture: '2026-12-04T18:00' });

  it('groups by forecast coverage of the ski days, all days first, none last, and a thin mean never outranks full coverage', () => {
    const index = {
      resorts: [
        resort('chamonix', 'french-alps', [day('2026-12-05', 20), day('2026-12-06', 30)], 'Chamonix'),
        resort('tarentaise-point', 'french-alps', [day('2026-12-05', 95)], 'Tarentaise Point'),
        resort('mixed', 'french-alps', [], 'Mixed'),
      ],
    };
    const m = computeTrip(rules, FIXTURE, index, null);
    const mine = m.fits.filter((f) => ['chamonix', 'tarentaise-point', 'mixed'].includes(f.plan.id));
    const groups = groupByCoverage(mine);
    expect(groups.map((g) => g.coverage)).toEqual(['all', 'some', 'none']);
    expect(mine.map((f) => f.name)).toEqual(['Chamonix', 'Tarentaise Point', 'Mixed']);
    const some = groups[1]!;
    expect([some.scoredMin, some.scoredMax, some.daysMax]).toEqual([1, 1, 2]);
  });

  it('means within 5 points are tied and listed by name; a bigger gap is ordered', () => {
    const dates = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'];
    const index = {
      resorts: [
        resort('chamonix', 'french-alps', dates.map((d) => day(d, 52)), 'Chamonix'),
        resort('tarentaise-point', 'french-alps', dates.map((d) => day(d, 56)), 'Tarentaise Point'),
        resort('mixed', 'french-alps', dates.map((d) => day(d, 80)), 'Mixed'),
      ],
    };
    const m = computeTrip({ ...rules, latestReturn: '2026-12-08T23:00' }, FIXTURE, index, null);
    const mine = m.fits.filter((f) => ['chamonix', 'tarentaise-point', 'mixed'].includes(f.plan.id));
    expect(mine.map((f) => f.name)).toEqual(['Mixed', 'Chamonix', 'Tarentaise Point']);
    expect(mine.map((f) => f.tiedWithPrevious)).toEqual([false, false, true]);
  });

  it('a group where every scored day is low confidence says so', () => {
    const index = { resorts: [resort('chamonix', 'french-alps', [day('2026-12-05', 20, 'low'), day('2026-12-06', 30, 'low')], 'Chamonix')] };
    expect(groupByCoverage(computeTrip(rules, FIXTURE, index, null).fits)[0]?.allLowConfidence).toBe(true);
    const mixed = { resorts: [resort('chamonix', 'french-alps', [day('2026-12-05', 20, 'low'), day('2026-12-06', 30)], 'Chamonix')] };
    expect(groupByCoverage(computeTrip(rules, FIXTURE, mixed, null).fits)[0]?.allLowConfidence).toBe(false);
  });

  it('a resort whose return has real daytime slack ranks above one that leaves almost no daylight, whatever the means', () => {
    let found: string | null = null;
    for (let t = Date.parse('2026-12-07T08:00:00Z'); t < Date.parse('2026-12-08T23:00:00Z') && !found; t += 30 * 60_000) {
      const iso = new Date(t).toISOString().slice(0, 16);
      const r = { ...rules, latestReturn: iso };
      const a = computeTrip(r, FIXTURE, null, null).fits;
      const cham = a.find((f) => f.plan.id === 'chamonix');
      const tar = a.find((f) => f.plan.id === 'tarentaise-point');
      if (cham?.plan.best && tar?.plan.best && cham.plan.best.daylightOk !== tar.plan.best.daylightOk) found = iso;
    }
    expect(found).not.toBeNull();
    const r = { ...rules, latestReturn: found as string };
    const base = computeTrip(r, FIXTURE, null, null).fits;
    const ok = base.find((f) => f.plan.best?.daylightOk)!.plan.id;
    const bad = base.find((f) => f.plan.best && !f.plan.best.daylightOk)!.plan.id;
    const dates = (id: string) => base.find((f) => f.plan.id === id)!.plan.best!.skiDates;
    const index = { resorts: [resort(ok, 'french-alps', dates(ok).map((d) => day(d, 10)), ok), resort(bad, 'french-alps', dates(bad).map((d) => day(d, 90)), bad)] };
    const m = computeTrip(r, FIXTURE, index, null);
    expect(m.fits.map((f) => f.plan.id).filter((id) => id === ok || id === bad)).toEqual([ok, bad]);
  });

  it('a day carries the model headline and the site’s own reading of the score', () => {
    const o = { ...day('2026-12-05', 9), headline: 'Uncertain: no good powder: only about 2 cm of loose snow.', new_snow_24h_cm: 2, class: 'powder' as const };
    const d = scoreDays(['2026-12-05'], resort('chamonix', 'french-alps', [o]), null)[0]!;
    expect(d.headline).toBe(o.headline);
    expect(d.reading).toMatch(/^Powder, /);
    expect(d.reading).not.toBe('Powder');
  });

  it('ignores the index’s percentage string, so a rounded-up figure never reaches the page', () => {
    const p = prob('chamonix', { '2026-12-05': 0.39 });
    p.resorts['chamonix']![0]!.display_p_powder_day = '40 %';
    expect(scoreDays(['2026-12-05'], resort('chamonix', 'french-alps', [day('2026-12-05', 50)]), p)[0]?.share).toBe(0.39);
  });
});

describe('a non-London origin never borrows London flight times', () => {
  const airports = FIXTURE.airports;
  it('has no assumption for another origin unless the user types one', () => {
    expect(flightAssumption('SLC', airports, 'LHR', {})?.minutes).toBe(630);
    expect(flightAssumption('SLC', airports, 'JFK', {})).toBeNull();
    expect(flightAssumption('GVA', airports, 'JFK', {})).toBeNull();
    expect(flightAssumption('HND', airports, 'JFK', {})).toBeNull();
    expect(flightAssumption('SLC', airports, 'JFK', { SLC: 330 })).toEqual({ minutes: 330, source: 'you' });
  });
});
