import { describe, expect, it } from 'vitest';
import { fixtureResorts, makeResort } from '../testing/outlookFixture';
import { addCompareId, compareOn, dayLabel, dayOn, lastDate, placeWords, removeCompareId, resolveIds, startDate, sureWords, topResortIds, weekDates, weekTable } from './compare';
import { commonToday } from './shareDate';

// Fixture: kiroro today 2026-11-30 (score 10, 62 on 12-03); asahidake today 2026-12-01 (20, 95 on 12-06); chamonix today 11-30 (30, 62 on 12-01).
const resorts = fixtureResorts();
const [kiroro, asahi, chamonix, shorty] = resorts as [(typeof resorts)[0], (typeof resorts)[0], (typeof resorts)[0], (typeof resorts)[0]];

describe('compare logic', () => {
  it('names days and places in words', () => {
    expect(dayLabel('2026-12-26')).toBe('Sat 26');
    expect(placeWords({ elevation: { base_m: 800, mid_m: 1200, top_m: 1700 } }, { band: 'top', aspect: 'N' })).toBe('upper mountain (1700 m), north-facing');
    expect(placeWords({ elevation: { base_m: 800, mid_m: 1200, top_m: 1700 } }, { band: 'base', aspect: 'SW' })).toContain('lower mountain');
    expect(sureWords('high')).toBe('pretty sure');
    expect(sureWords('low')).toBe('not very sure');
    expect(sureWords(undefined)).toBeNull();
  });

  it('matches a date against each resort’s own days', () => {
    expect(dayOn(kiroro, '2026-11-30')?.kind).toBe('today');
    expect(dayOn(asahi, '2026-11-30')?.kind).toBe('past');
    expect(dayOn(shorty, '2026-12-05')).toBeNull();
  });

  it('marks the highest score, shares a tie, and marks none for a single resort', () => {
    const c = compareOn([kiroro, chamonix], '2026-12-01');
    expect(c.winners).toEqual(['chamonix']);
    expect(c.entries.map((e) => e.winner)).toEqual([false, true]);
    expect(c.tie).toBe(false);
    const tie = compareOn([makeResort('a', 'A', 'x', '2026-11-30', [{ score: 50 }, { score: 50 }, { score: 50 }, { score: 50 }]), makeResort('b', 'B', 'x', '2026-11-30', [{ score: 50 }, { score: 50 }, { score: 50 }, { score: 50 }])], '2026-11-30');
    expect(tie.winners).toEqual(['a', 'b']);
    expect(tie.tie).toBe(true);
    expect(compareOn([kiroro], '2026-12-01').winners).toEqual([]);
    // Only one of two has a day on this date: nothing to compare, so no winner.
    expect(compareOn([kiroro, shorty], '2026-12-05').winners).toEqual([]);
  });

  it('builds the week from the common today, up to 7 dates, stopping where the data stops', () => {
    expect(commonToday(resorts)).toBe('2026-11-30');
    const dates = weekDates(resorts, '2026-11-30');
    expect(dates).toHaveLength(7);
    expect(dates[0]).toBe('2026-11-30');
    expect(dates[6]).toBe('2026-12-06');
    expect(weekDates([shorty], '2026-11-30')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(weekDates(resorts, null)).toEqual([]);
    expect(lastDate(resorts)).toBe('2026-12-07');
  });

  it('week table: resorts as rows, one winner per column, gaps where a resort has no day', () => {
    const rows = weekTable([kiroro, chamonix, shorty], ['2026-12-01', '2026-12-05']);
    expect(rows.map((r) => r.resort.id)).toEqual(['kiroro', 'chamonix', 'short']);
    expect(rows[1]?.cells[0]?.winner).toBe(true);
    expect(rows[0]?.cells[0]?.winner).toBe(false);
    expect(rows[2]?.cells[1]?.day).toBeNull();
  });

  it('keeps the chosen list to known ids, no repeats, at most four', () => {
    const known = new Set(['a', 'b', 'c', 'd', 'e']);
    let ids: string[] = [];
    for (const id of ['a', 'a', 'b', 'zz', 'c', 'd', 'e']) ids = addCompareId(ids, id, known);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
    expect(removeCompareId(ids, 'b')).toEqual(['a', 'c', 'd']);
    expect(resolveIds(['kiroro', 'nope', 'kiroro', 'chamonix'], resorts)).toEqual(['kiroro', 'chamonix']);
  });

  it('opens on a date from the link, else the day offset, else today', () => {
    expect(startDate('2026-12-03', 1, '2026-11-30')).toBe('2026-12-03');
    expect(startDate(null, 2, '2026-11-30')).toBe('2026-12-02');
    expect(startDate(null, null, '2026-11-30')).toBe('2026-11-30');
    expect(startDate(null, 9, '2026-11-30')).toBe('2026-11-30');
    expect(startDate(null, 1, null)).toBeNull();
  });

  it('suggests the best three for a date', () => {
    expect(topResortIds(resorts, '2026-12-01', 2)).toEqual(['chamonix', 'asahidake']);
    expect(topResortIds(resorts, '2026-12-06', 1)).toEqual(['asahidake']);
    expect(topResortIds(resorts, '2027-01-01', 3)).toEqual([]);
  });
});
