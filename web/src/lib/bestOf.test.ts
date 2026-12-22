import { describe, expect, it } from 'vitest';
import { fixtureResorts, makeResort } from '../testing/outlookFixture';
import { buildAnswer, dayLabel, rankResorts } from './bestOf';

describe('rankResorts', () => {
  it('ranks by score, then new snow, then name, with no-data resorts last', () => {
    const r = rankResorts(fixtureResorts(), 5, null);
    expect(r.map((x) => x.resort.id)).toEqual(['asahidake', 'chamonix', 'kiroro', 'short']);
    expect(r[3]?.outlook).toBeNull();
  });
  it('filters by region, and by favourites for "my"', () => {
    expect(rankResorts(fixtureResorts(), 0, 'french-alps').map((x) => x.resort.id)).toEqual(['chamonix', 'short']);
    expect(rankResorts(fixtureResorts(), 0, 'my', ['kiroro']).map((x) => x.resort.id)).toEqual(['kiroro']);
    expect(rankResorts(fixtureResorts(), 0, 'my', [])).toEqual([]);
  });
});

describe('dayLabel', () => {
  it('names the weekday and day of the month from the common today', () => {
    expect(dayLabel(0, '2026-12-21')).toBe('Mon 21');
    expect(dayLabel(5, '2026-12-21')).toBe('Sat 26');
    expect(dayLabel(-1, '2026-12-21')).toBe('Sun 20');
  });
  it('falls back to words without a date or outside the range', () => {
    expect(dayLabel(0, null)).toBe('today');
    expect(dayLabel(2, null)).toBe('in 2 days');
    expect(dayLabel(-3, null)).toBe('3 days ago');
  });
});

describe('buildAnswer', () => {
  const resorts = fixtureResorts();
  it('names the three best for the day', () => {
    const a = buildAnswer(rankResorts(resorts, 5, null), 5, '2026-11-30', null);
    expect(a.heading).toBe('Best on Sat 5');
    expect(a.quiet).toBe(false);
    expect(a.picks.map((p) => p.resort.id)).toEqual(['asahidake', 'chamonix', 'kiroro']);
  });
  it('says "today" with the date for offset 0 and adds the region', () => {
    const a = buildAnswer(rankResorts(resorts, 1, 'french-alps'), 1, '2026-11-30', 'french-alps');
    expect(a.heading).toBe('Best on Tue 1 in French Alps');
    const today = [makeResort('a', 'Alpha', 'x', '2026-11-30', [{ score: 10 }, { score: 10 }, { score: 10 }, { score: 70 }])];
    expect(buildAnswer(rankResorts(today, 0, null), 0, '2026-11-30', null).heading).toBe('Best today, Mon 30');
  });
  it('says slim pickings on a quiet day and still names the best of it', () => {
    const quiet = [makeResort('a', 'Alpha', 'x', '2026-11-30', [{ score: 10 }, { score: 10 }, { score: 10 }, { score: 31 }])];
    const a = buildAnswer(rankResorts(quiet, 0, null), 0, '2026-11-30', null);
    expect(a.heading).toBe('Not much good snow today');
    expect(a.note).toBe('Best of a quiet day:');
    expect(a.picks).toHaveLength(1);
    expect(a.quiet).toBe(true);
  });
  it('says so plainly with nothing to rank', () => {
    expect(buildAnswer([], 0, null, 'my').note).toBe('Star a resort and it will show up here.');
    expect(buildAnswer(rankResorts(resorts, 2, 'french-alps'), 2, null, null).picks.map((p) => p.resort.id)).toEqual(['chamonix', 'short']);
    const none = buildAnswer(rankResorts([makeResort('e', 'E', 'x', '2026-11-30', [])], 0, null), 0, null, null);
    expect(none.picks).toEqual([]);
    expect(none.note).toBe('No resort has data for this day.');
  });
});
