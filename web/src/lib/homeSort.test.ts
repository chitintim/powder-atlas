import { describe, expect, it } from 'vitest';
import { validateSummary, type SummaryFile } from '../data/summary';
import { makeResort } from '../testing/outlookFixture';
import { rankResorts } from './bestOf';
import { NO_SUMMARY_REASON, OLD_FORECAST_REASON, sortBlocked, sortNote, sortRanked, type TotalsSort } from './homeSort';
import { TOTALS_NOTE } from './nextSnow';
import { rankWeekend } from './weekend';

const NOW = new Date('2026-12-23T12:00:00Z');
const DATES = Array.from({ length: 7 }, (_, i) => `2026-12-${23 + i}`);
type Json = Record<string, unknown>;

const entry = (snow: (number | null)[]): Json => ({ status: 'ok', ensemble: 'ok', days: snow.map((v, i) => ({ date: DATES[i], new_snow_cm: v })) });

function file(resorts: Record<string, Json>, fetched = '2026-12-23T09:00:00Z'): SummaryFile {
  return validateSummary({ schema_version: 1, source_fetched_at: { forecast: fetched, ensemble: fetched }, resorts }) as SummaryFile;
}

const resorts = ['a', 'b', 'c', 'd'].map((id) => makeResort(id, id.toUpperCase(), 'hokkaido', '2026-12-23', Array.from({ length: 10 }, () => ({ score: 50 }))));
const ranked = rankResorts(resorts, 0, null);
// The first figure is today's: it must never count.
const summary = file({
  a: entry([0, 1, 1, 1, 1, 1, 1]),
  b: entry([50, 10, 0, 0, 0, 0, 0]),
  c: entry([2, 2, null, 2, 2, 2, 2]),
  d: entry([90, 0, 0, 0, 9, 9, 9]),
});
const order = (sort: TotalsSort) => sortRanked(ranked, sort, summary, NOW).map((r) => r.resort.id);
const figure = (sort: TotalsSort, id: string) => sortRanked(ranked, sort, summary, NOW).find((r) => r.resort.id === id)?.figure.replace(/\u00a0/g, ' ');

describe('home sort', () => {
  it('orders by the totals from tomorrow and puts unknown totals last, saying so', () => {
    expect(order('snow3')).toEqual(['b', 'a', 'd', 'c']);
    expect(order('snow5')).toEqual(['d', 'b', 'a', 'c']);
    expect(figure('snow3', 'b')).toMatch(/^Next 3 mornings: (about )?10 cm$/);
    expect(figure('snow5', 'd')).toMatch(/^Next 5 mornings: about 18 cm \(rough\)$/);
    expect(figure('snow3', 'c')).toBe('Next 3 mornings: Not available');
  });
  it('is off without a summary, or with an old one, with a reason', () => {
    expect(sortBlocked('best', null, NOW)).toBeNull();
    expect(sortBlocked('snow3', undefined, NOW)).toBe('');
    expect(sortBlocked('snow3', null, NOW)).toBe(NO_SUMMARY_REASON);
    expect(sortBlocked('snow5', file({}, '2026-12-22T09:00:00Z'), NOW)).toBe(OLD_FORECAST_REASON);
    expect(sortBlocked('snow5', summary, NOW)).toBeNull();
  });
  it('has one caveat for the totals', () => {
    expect(sortNote('best')).toBeNull();
    expect(sortNote('snow3')).toContain(TOTALS_NOTE);
    expect(sortNote('snow3')).toContain('Model figures for mid mountain.');
  });
});

describe('this weekend', () => {
  const zoned = (id: string, timezone: string, today: string, scores: number[]) => ({
    ...makeResort(id, id, 'hokkaido', today, scores.map((score) => ({ score })), 0),
    timezone,
  });
  it('takes each resort\u2019s own Saturday and Sunday', () => {
    // Sunday 08:00 in Tokyo, still Saturday in Utah.
    const now = new Date('2026-12-26T23:00:00Z');
    const rows = rankWeekend([zoned('jp', 'Asia/Tokyo', '2026-12-27', [40]), zoned('ut', 'America/Denver', '2026-12-26', [30, 90])], null, [], now);
    expect(rows.map((r) => r.resort.id)).toEqual(['ut', 'jp']);
    const [ut, jp] = rows;
    expect([ut?.saturday.day.date, ut?.sunday.day.date, ut?.better]).toEqual(['2026-12-26', '2026-12-27', 'Sunday']);
    expect([jp?.saturday.day.date, jp?.saturday.state, jp?.sunday.state, jp?.better]).toEqual(['2026-12-26', 'past', 'ok', 'Sunday']);
  });
  it('marks a day beyond the data as not forecast yet, and ranks the unknown last', () => {
    const rows = rankWeekend([zoned('none', 'UTC', '2026-12-23', [99]), zoned('some', 'UTC', '2026-12-23', [10, 10, 10, 20])], null, [], NOW);
    expect(rows.map((r) => r.resort.id)).toEqual(['some', 'none']);
    expect([rows[0]?.saturday.state, rows[0]?.sunday.state]).toEqual(['ok', 'not_forecast']);
    expect([rows[1]?.saturday.state, rows[1]?.best]).toEqual(['not_forecast', null]);
  });
});
