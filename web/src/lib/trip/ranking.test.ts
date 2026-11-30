import { describe, expect, it } from 'vitest';
import type { IndexResort, OutlookDay, ProbabilityIndex } from '../../data/types';
import { DEFAULT_BUFFERS } from './assumptions';
import { computeTrip, groupByRegion, scoreDays } from './ranking';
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
    expect(names.slice(0, 2)).toEqual(['Tarentaise Point', 'Chamonix']); // 55 against 55
    const cham = m.fits.find((f) => f.name === 'Chamonix')!;
    expect(cham.days.map((d) => d.score)).toEqual([70, 40]);
    expect(cham.mean).toBe(55);
    expect(cham.min).toBe(40);
    expect(cham.lowConfidenceDays).toBe(1);
  });

  it('ties are marked inside a region, and the higher minimum goes first', () => {
    const m = computeTrip(rules, FIXTURE, index, null);
    const groups = groupByRegion(m.fits);
    const fr = groups.find((g) => g.region === 'french-alps')!;
    expect(fr.items[0]?.tiedWithPrevious).toBe(false);
    expect(fr.items[1]?.tiedWithPrevious).toBe(true);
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

  it('the powder-day chance uses the site’s rounding and is hidden under 5 %', () => {
    const r = resort('chamonix', 'french-alps', [day('2026-12-05', 70), day('2026-12-06', 40)]);
    const days = scoreDays(['2026-12-05', '2026-12-06'], r, prob('chamonix', { '2026-12-05': 0.27, '2026-12-06': 0.01 }));
    expect(days[0]?.chance).toBe('25 %');
    expect(days[1]?.chance).toBeNull();
  });

  it('resorts that do not fit carry their reason', () => {
    const m = computeTrip(rules, FIXTURE, index, null);
    const far = m.doesNotFit.find((e) => e.id === 'far');
    expect(far?.reason).toMatch(/longer than your limit/);
    expect(m.doesNotFit.map((e) => e.id)).toContain('pass-only');
  });
});
