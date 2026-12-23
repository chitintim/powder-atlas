import { describe, expect, it } from 'vitest';
import { fixtureProbability, fixtureResorts, makeResort } from '../testing/outlookFixture';
import { buildGrid, buildRow, cellName, columnLabel, ensembleBit, sortRows, summarise } from './outlookGrid';

const rowsOf = () => fixtureResorts().map(buildRow);

describe('outlook grid model', () => {
  it('aligns columns by offset from each resort\'s own today, so dates differ across time zones', () => {
    const [kiroro, asahi] = rowsOf();
    // Offset 0 is that resort's own today: Kiroro is on 30 Nov, the other Hokkaido-fixture resort is a day ahead.
    expect(kiroro?.cells.find((c) => c.offset === 0)?.day?.date).toBe('2026-11-30');
    expect(asahi?.cells.find((c) => c.offset === 0)?.day?.date).toBe('2026-12-01');
    expect(kiroro?.cells.map((c) => c.offset)).toEqual([-3, -2, -1, 0, 1, 2, 3, 4, 5, 6]);
  });
  it('leaves null cells for a resort with fewer days', () => {
    const short = rowsOf()[3];
    expect(short?.cells.map((c) => c.day !== null)).toEqual([true, true, true, true, true, true, false, false, false, false]);
    expect(short?.best?.score).toBe(5);
  });
  it('best day ahead ignores past days and takes the earliest on a tie', () => {
    const r = buildRow(makeResort('a', 'A', 'x', '2026-11-30', [{ score: 99 }, { score: 1 }, { score: 1 }, { score: 40 }, { score: 70 }, { score: 70 }]));
    expect(r.best).toEqual({ score: 70, offset: 1, date: '2026-12-01' });
  });
  it('sorts by best day, ties by name', () => {
    const names = (s: 'best' | 'snow' | 'name') => sortRows(rowsOf(), s).map((r) => r.resort.name);
    expect(names('best')).toEqual(['Asahidake', 'Chamonix', 'Kiroro', 'Shorty']);
    // Chamonix and Kiroro tie at 62: name order decides.
    expect(names('name')).toEqual(['Asahidake', 'Chamonix', 'Kiroro', 'Shorty']);
    expect(names('snow')).toEqual(['Asahidake', 'Kiroro', 'Chamonix', 'Shorty']);
  });
  it('ties on best are broken by name, not input order', () => {
    const a = buildRow(makeResort('b', 'Bravo', 'x', '2026-11-30', [{ score: 50 }, { score: 50 }, { score: 50 }, { score: 50 }]));
    const b = buildRow(makeResort('a', 'Alpha', 'x', '2026-11-30', [{ score: 50 }, { score: 50 }, { score: 50 }, { score: 50 }]));
    expect(sortRows([a, b], 'best').map((r) => r.resort.name)).toEqual(['Alpha', 'Bravo']);
  });
  it('resorts without a day ahead go last', () => {
    const none = buildRow(makeResort('n', 'Aaa', 'x', '2026-11-30', [{ score: 90 }, { score: 90 }, { score: 90 }, null]));
    const some = buildRow(makeResort('s', 'Zzz', 'x', '2026-11-30', [null, null, null, { score: 3 }]));
    expect(sortRows([none, some], 'best').map((r) => r.resort.name)).toEqual(['Zzz', 'Aaa']);
  });
  it('groups by region in the given order and filters', () => {
    const g = buildGrid(fixtureResorts(), ['hokkaido', 'french-alps', 'tohoku'], null, 'name');
    expect(g.map((x) => x.region)).toEqual(['hokkaido', 'french-alps']);
    expect(buildGrid(fixtureResorts(), ['hokkaido', 'french-alps'], 'french-alps', 'name').flatMap((x) => x.rows.map((r) => r.resort.name))).toEqual(['Chamonix', 'Shorty']);
  });
  it('labels columns', () => {
    expect([-3, -1, 0, 1, 2, 6].map((o) => columnLabel(o))).toEqual(['3 days ago', 'Yesterday', 'Today', 'Tomorrow', '+2 days', '+6 days']);
    // With the date most resorts call today the columns carry the weekday.
    expect([-1, 0, 1, 5].map((o) => columnLabel(o, '2026-12-21'))).toEqual(['Sun 20', 'Today', 'Tue 22', 'Sat 26']);
  });
});

describe('outlook summary sentence', () => {
  it('names the best day and counts resorts at 60 or more', () => {
    expect(summarise(rowsOf())).toBe('Best day ahead: Asahidake on Sun 6 Dec (score 95). 3 resorts reach 60 or more from today through the next 6 days.');
  });
  it('says one resort in the singular', () => {
    const rows = rowsOf().filter((r) => r.resort.id !== 'kiroro' && r.resort.id !== 'chamonix');
    expect(summarise(rows)).toContain('1 resort reaches 60 or more from today through the next 6 days.');
  });
  it('says so when the best is between 40 and 59', () => {
    const r = buildRow(makeResort('a', 'Alpha', 'x', '2026-11-30', [{ score: 10 }, { score: 10 }, { score: 10 }, { score: 10 }, { score: 52 }]));
    expect(summarise([r])).toBe('Best day ahead: Alpha on Tue 1 Dec (score 52). No resort reaches 60 from today through the next 6 days.');
  });
  it('says plainly when nothing reaches 40', () => {
    const r = buildRow(makeResort('a', 'Alpha', 'x', '2026-11-30', [{ score: 10 }, { score: 10 }, { score: 10 }, { score: 39 }]));
    expect(summarise([r])).toBe('No resort reaches 40 from today through the next 6 days in this model.');
  });
  it('handles no rows', () => {
    expect(summarise([])).toBe('No forecast days to summarise.');
  });
});

describe('cell wording and ensemble bit', () => {
  it('reads like a sentence', () => {
    const [kiroro] = rowsOf();
    const day = kiroro?.cells.find((c) => c.offset === 2)?.day ?? null;
    const ens = ensembleBit(fixtureProbability(), 'kiroro', '2026-12-02');
    expect(ens).toBeNull();
    expect(cellName('Kiroro', 2, day, null)).toBe('Kiroro, In 2 days, Wed 2 Dec local date: score 62, very good, settled powder, 8\u00a0cm new by 09:00, forecast uncertain.');
    expect(cellName('Kiroro', 1, null, null)).toBe('Kiroro, Tomorrow: no data.');
  });
  it('has an ensemble tag only from 5 %', () => {
    expect(ensembleBit(fixtureProbability(), 'kiroro', '2026-12-01')).toMatchObject({ short: 'powder day in 4 of 10 runs', cell: '4 of 10 runs', full: 'In 4 of 10 forecast runs, a powder day (mid mountain)' });
    expect(ensembleBit(fixtureProbability(), 'kiroro', '2026-12-02')).toBeNull();
    expect(ensembleBit(null, 'kiroro', '2026-12-01')).toBeNull();
  });
  it('says dry spells without a scale word', () => {
    const r = buildRow(makeResort('a', 'A', 'x', '2026-11-30', [{ score: 3, snow: 0.4, cls: 'firm' }, { score: 3, snow: 0, cls: 'firm' }, { score: 3, snow: 0, cls: 'firm' }, { score: 3, snow: 0, cls: 'firm' }]));
    const d = r.cells.find((c) => c.offset === 0)?.day ?? null;
    expect(cellName('A', 0, d, null)).toBe('A, Today, Mon 30 Nov local date: score 3, no fresh snow, no new snow by 09:00.');
  });
});
