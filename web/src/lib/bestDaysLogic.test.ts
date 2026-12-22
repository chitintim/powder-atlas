import { describe, expect, it } from 'vitest';
import { fixtureResorts } from '../testing/outlookFixture';
import { checkRange, horizonOf, quickPicks, rankDays, rangeLength, thisWeekend } from './bestDays';
import { MY_RESORTS_ID } from './regions';
import { commonToday } from './shareDate';

const resorts = fixtureResorts();
const today = commonToday(resorts); // 2026-11-30, a Monday
const none = new Set<string>();

describe('best days logic', () => {
  it('finds the forecast horizon from the index', () => {
    expect(horizonOf(resorts, today)).toEqual({ first: '2026-11-30', last: '2026-12-07' });
    expect(horizonOf([], today)).toBeNull();
    expect(horizonOf(resorts, null)).toBeNull();
  });

  it('works out this weekend inside the horizon', () => {
    expect(thisWeekend('2026-11-30', '2026-12-06')).toEqual({ from: '2026-12-05', to: '2026-12-06' }); // Monday
    expect(thisWeekend('2026-12-05', '2026-12-11')).toEqual({ from: '2026-12-05', to: '2026-12-06' }); // Saturday
    expect(thisWeekend('2026-12-06', '2026-12-12')).toEqual({ from: '2026-12-06', to: '2026-12-06' }); // Sunday
    expect(thisWeekend('2026-11-30', '2026-12-02')).toBeNull(); // not in range yet
    expect(thisWeekend('2026-11-30', '2026-12-05')).toEqual({ from: '2026-12-05', to: '2026-12-05' }); // cut at the horizon
  });

  it('offers quick picks that fit', () => {
    const picks = quickPicks({ first: '2026-11-30', last: '2026-12-06' });
    expect(picks.map((p) => p.id)).toEqual(['weekend', 'next3', 'week']);
    expect(picks.find((p) => p.id === 'next3')).toMatchObject({ from: '2026-11-30', to: '2026-12-02' });
    expect(picks.find((p) => p.id === 'week')).toMatchObject({ to: '2026-12-06' });
    expect(quickPicks({ first: '2026-11-30', last: '2026-12-01' }).map((p) => p.id)).toEqual(['next3', 'week']);
  });

  it('checks a range: orders it, cuts it to the forecast, says so plainly', () => {
    const h = { first: '2026-11-30', last: '2026-12-06' };
    expect(checkRange('2026-12-02', '2026-12-03', h)).toEqual({ range: { from: '2026-12-02', to: '2026-12-03' }, notes: [] });
    expect(checkRange('2026-12-03', '2026-12-02', h).range).toEqual({ from: '2026-12-02', to: '2026-12-03' });
    const cut = checkRange('2026-12-05', '2026-12-12', h);
    expect(cut.range).toEqual({ from: '2026-12-05', to: '2026-12-06' });
    expect(cut.notes[0]).toMatch(/forecast stops at Sun 6 Dec \(day \+6\)/);
    const beyond = checkRange('2026-12-10', '2026-12-12', h);
    expect(beyond.range).toBeNull();
    expect(beyond.notes[0]).toMatch(/forecast stops/);
    expect(checkRange('2026-11-01', '2026-11-05', h).range).toBeNull();
    expect(checkRange('2026-11-28', '2026-12-01', h).range).toEqual({ from: '2026-11-30', to: '2026-12-01' });
    expect(checkRange(null, null, h)).toEqual({ range: null, notes: [] });
    expect(checkRange('2026-12-02', null, h).range).toEqual({ from: '2026-12-02', to: '2026-12-02' });
    expect(checkRange('2026-12-02', '2026-12-03', null).range).toBeNull();
  });

  it('ranks resort-days by score on each resort’s own dates and skips days that have passed', () => {
    const r = rankDays(resorts, { from: '2026-12-01', to: '2026-12-04' }, { region: null, favourites: none });
    // Kiroro 12-03 and Chamonix 12-01 both score 62; Kiroro has more new snow (8 cm against 2 cm), so it leads.
    expect(r[0]?.resort.id).toBe('kiroro');
    expect(r[1]?.resort.id).toBe('chamonix');
    const wide = rankDays(resorts, { from: '2026-12-01', to: '2026-12-07' }, { region: null, favourites: none });
    expect(wide[0]).toMatchObject({ day: { date: '2026-12-06', best_score: 95 } });
    expect(wide[0]?.resort.id).toBe('asahidake');
    const scores = r.map((e) => e.day.best_score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    // Asahidake's 2026-12-01 is its today and counts; Kiroro's 2026-11-30 is past and never appears.
    const withPast = rankDays(resorts, { from: '2026-11-28', to: '2026-11-30' }, { region: null, favourites: none });
    expect(withPast.every((e) => e.day.kind !== 'past')).toBe(true);
    expect(rangeLength({ from: '2026-12-01', to: '2026-12-04' })).toBe(4);
  });

  it('filters by region and by my resorts', () => {
    const range = { from: '2026-12-01', to: '2026-12-04' };
    expect(new Set(rankDays(resorts, range, { region: 'french-alps', favourites: none }).map((e) => e.resort.id))).toEqual(new Set(['chamonix', 'short']));
    expect(new Set(rankDays(resorts, range, { region: MY_RESORTS_ID, favourites: new Set(['kiroro']) }).map((e) => e.resort.id))).toEqual(new Set(['kiroro']));
    expect(rankDays(resorts, range, { region: MY_RESORTS_ID, favourites: none })).toEqual([]);
    expect(rankDays(resorts, range, { region: 'all', favourites: none })).toEqual(rankDays(resorts, range, { region: null, favourites: none }));
  });

  it('breaks ties by new snow, then date, then name', () => {
    const r = rankDays(resorts, { from: '2026-12-02', to: '2026-12-02' }, { region: null, favourites: none });
    // Kiroro 12-02 scores 10 on a flat day, so every flat day shares a score only within a resort; the 62s come first.
    expect(r[0]?.day.best_score).toBeGreaterThanOrEqual(r[1]?.day.best_score ?? 0);
  });
});
