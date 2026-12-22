import { describe, expect, it } from 'vitest';
import type { IndexFile, OutlookDay, ResortFile } from '../data/types';
import { createStore } from '../state';
import { localDateAt, openingDayIndex, outlookAt, relabelDays, todayOf } from './days';
import { commonToday } from './shareDate';

/** A file as written on 21 Dec: three past days, today, six forecast days. */
function days(): OutlookDay[] {
  return Array.from({ length: 10 }, (_, i) => ({
    date: `2026-12-${18 + i}`,
    kind: i < 3 ? 'past' : i === 3 ? 'today' : 'forecast',
    best_score: 50,
    best_cell: { band: 'mid', aspect: 'N' },
    class: 'powder',
    new_snow_24h_cm: 5,
    headline: '',
  })) as OutlookDay[];
}
const at = (iso: string) => Date.parse(iso);

describe('the date at a time in a zone', () => {
  it('differs across the date line', () => {
    const now = at('2026-12-22T11:00:00Z');
    expect(localDateAt('Pacific/Auckland', now)).toBe('2026-12-23');
    expect(localDateAt('America/Denver', now)).toBe('2026-12-22');
    expect(localDateAt('Pacific/Honolulu', at('2026-12-22T09:00:00Z'))).toBe('2026-12-21');
  });
  it('follows daylight saving', () => {
    // Paris is UTC+1 in winter and UTC+2 after 28 March 2027.
    expect(localDateAt('Europe/Paris', at('2027-03-27T22:30:00Z'))).toBe('2027-03-27');
    expect(localDateAt('Europe/Paris', at('2027-03-28T22:30:00Z'))).toBe('2027-03-29');
    expect(localDateAt('Europe/Paris', at('2027-10-31T22:30:00Z'))).toBe('2027-10-31');
  });
  it('falls back to UTC for an unknown zone', () => {
    expect(localDateAt('Nowhere/Land', at('2026-12-22T23:00:00Z'))).toBe('2026-12-22');
  });
});

describe('relabelling', () => {
  it('moves "today" on when the data is a day old', () => {
    const d = days();
    relabelDays(d, '2026-12-22');
    expect(d.filter((x) => x.kind === 'today').map((x) => x.date)).toEqual(['2026-12-22']);
    expect(d.filter((x) => x.kind === 'past')).toHaveLength(4);
    expect(outlookAt(d, 0)?.date).toBe('2026-12-22');
    expect(outlookAt(d, -1)?.date).toBe('2026-12-21');
    expect(outlookAt(d, 6)).toBeNull();
    expect(openingDayIndex(d)).toBe(4);
  });
  it('leaves no "today" when the data is older than its whole horizon', () => {
    const d = days();
    relabelDays(d, '2027-01-10');
    expect(d.every((x) => x.kind === 'past')).toBe(true);
    expect(todayOf(d)).toBe('2027-01-10');
    expect(outlookAt(d, 0)).toBeNull();
    expect(outlookAt(d, -14)?.date).toBe('2026-12-27');
    expect(openingDayIndex(d)).toBe(9);
    expect(commonToday([{ outlook: d }])).toBe('2027-01-10');
  });
  it('opens on the first day after today when today itself is missing', () => {
    const d = days().slice(5);
    relabelDays(d, '2026-12-21');
    expect(openingDayIndex(d)).toBe(0);
    expect(openingDayIndex([])).toBe(-1);
  });
});

describe('the store', () => {
  const index = () =>
    ({
      schema_version: 1,
      generated_at: '2026-12-21T00:00:00Z',
      attribution: [],
      resorts: [
        { id: 'a', timezone: 'Asia/Tokyo', outlook: days() },
        { id: 'b', timezone: 'America/Denver', outlook: days() },
      ],
    }) as unknown as IndexFile;
  const today = (list: readonly { date: string; kind: string }[]) => list.find((x) => x.kind === 'today')?.date;

  it('uses each resort’s own zone, for the index and for files fetched later, and follows the clock', async () => {
    let now = at('2026-12-22T17:00:00Z'); // 23 Dec in Tokyo, 22 Dec in Denver
    const file = { id: 'a', resort: { timezone: 'Asia/Tokyo' }, days: days() } as unknown as ResortFile;
    const prob = { resort_id: 'a', days: [{ date: '2026-12-22', kind: 'today' }] };
    const store = createStore(index(), false, { resort: async () => file, probability: async () => prob as never }, undefined, () => now);
    expect(today(store.index.resorts[0]!.outlook)).toBe('2026-12-23');
    expect(today(store.index.resorts[1]!.outlook)).toBe('2026-12-22');
    expect(today((await store.getResort('a')).days)).toBe('2026-12-23');
    expect((await store.getProbability('a'))?.days[0]?.kind).toBe('past');
    now += 86_400_000;
    store.refreshToday?.();
    expect(today(store.index.resorts[1]!.outlook)).toBe('2026-12-23');
    expect(today(file.days)).toBe('2026-12-24');
  });
  it('keeps the file’s labels when it has no clock (tests)', () => {
    const store = createStore(index(), false);
    expect(today(store.index.resorts[0]!.outlook)).toBe('2026-12-21');
    expect(store.refreshToday).toBeUndefined();
  });
});
