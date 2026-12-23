import { beforeEach, describe, expect, it, vi } from 'vitest';
import sample from '../../dev-data/sample-data/summary.json';
import type { FetchLike } from './load';

const load = () => import('./summary');
const respond = (body: string, status = 200): FetchLike => vi.fn(async () => new Response(body, { status }));
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const copy = (): Json => structuredClone(sample) as unknown as Json;

beforeEach(() => vi.resetModules());

describe('validateSummary', () => {
  it('reads the sample file unchanged, apart from the totals it does not use', async () => {
    const { validateSummary } = await load();
    const want = copy();
    for (const r of Object.values<Json>(want.resorts)) delete r.totals;
    expect(validateSummary(sample)).toEqual(want);
  });

  it('loads a file of the older shape without error, with no next snow', async () => {
    const { validateSummary } = await load();
    const f = copy();
    const r = f.resorts.kiroro;
    delete r.stretches;
    for (const d of r.days) delete d.p_5cm;
    r.storms = { status: 'found', share_runs_any_spell: 1, checked_to: '2026-12-07', list: [{ start: { date: '2026-12-02', part: 'evening' }, end: null, share_runs: 0.9 }] };
    r.next_powder_day = { status: 'likely', date: '2026-12-02', share: 0.6, in_10: 6, score: 80 };
    const file = validateSummary(f)!;
    expect(file.resorts.kiroro!.stretches.status).toBe('unavailable');
    const { nextSnow, powderWatch, snowContext } = await import('../lib/nextSnow');
    const ctx = snowContext(file, 'Asia/Tokyo', new Date(file.generated_at!));
    expect(nextSnow(file.resorts.kiroro!, ctx)).toMatchObject({ lines: ['Not available'], share: null, short: null });
    expect(powderWatch(file.resorts.kiroro!, ctx)).toBeNull();
  });

  it('one stretch it cannot read makes the whole list unavailable, never skips to a later one', async () => {
    const { validateSummary } = await load();
    const f = copy();
    delete f.resorts.kiroro.stretches.list[0].min_day_share;
    expect(validateSummary(f)!.resorts.kiroro!.stretches).toMatchObject({ status: 'unavailable', list: [] });
  });

  it('turns a missing or wrong-type field into null, never 0, and ignores unknown fields', async () => {
    const { validateSummary } = await load();
    const f = copy();
    const r = f.resorts.kiroro;
    r.days[0].new_snow_cm = '12';
    r.days[0].p_powder_day = 1.4;
    r.days[0].class = 'fluff';
    delete r.days[0].score;
    r.days[1] = { nonsense: true };
    r.totals = 'lots';
    r.stretches.list[0].open_end = 'yes';
    r.stretches.list[0].total_p10_cm = -3;
    r.stretches.list[0].n_days = 99;
    r.ensemble = 7;
    r.extra = 1;
    f.extra = 1;
    const out = validateSummary(f)!.resorts.kiroro!;
    expect(out.days).toHaveLength(6);
    expect(out.days[0]).toMatchObject({ new_snow_cm: null, p_powder_day: null, class: null, score: null });
    expect(out.stretches.list[0]).toMatchObject({ open_end: false, total_p10_cm: null, n_days: 2 });
    expect(out.ensemble).toBeNull();
    expect(out).not.toHaveProperty('extra');
  });

  it('copes with a resort that is an empty object, and skips one that is not an object', async () => {
    const { validateSummary } = await load();
    const out = validateSummary({ schema_version: 1, resorts: { a: {}, b: 3 } })!;
    expect(out.resorts.a).toMatchObject({ days: [], stretches: { status: 'unavailable', list: [] } });
    expect(out.resorts.b).toBeUndefined();
    expect(out.source_fetched_at).toEqual({ forecast: null, ensemble: null });
  });

  it.each([[null], [[]], ['text'], [{}], [{ schema_version: 2, resorts: {} }], [{ schema_version: 1 }]])('refuses %j', async (input) => {
    const { validateSummary } = await load();
    expect(validateSummary(input)).toBeNull();
  });
});

describe('loadSummary', () => {
  it('fetches once and finds a resort', async () => {
    const { summaryFor } = await load();
    const fetchFn = respond(JSON.stringify(sample));
    expect((await summaryFor('kiroro', fetchFn))?.status).toBe('ok');
    expect(await summaryFor('toString', fetchFn)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toMatch(/data\/summary\.json$/);
  });

  it('reads the sample copy only when asked', async () => {
    const { loadSummary } = await load();
    const fetchFn = respond(JSON.stringify(sample));
    await loadSummary(fetchFn, true);
    expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toMatch(/sample-data\/summary\.json$/);
  });

  it.each([
    ['missing', respond('', 404)],
    ['server error', respond('', 500)],
    ['truncated', respond(JSON.stringify(sample).slice(0, 500))],
    ['wrong version', respond('{"schema_version": 9}')],
    ['offline', vi.fn(async () => Promise.reject(new Error('offline'))) as FetchLike],
  ])('gives null when the file is %s, and tries again later', async (_name, fetchFn) => {
    const { loadSummary } = await load();
    expect(await loadSummary(fetchFn)).toBeNull();
    expect(await loadSummary(respond(JSON.stringify(sample)))).not.toBeNull();
  });
});

describe('ages', () => {
  const now = new Date('2026-12-02T00:00:00Z');
  it('counts the forecast and the runs separately', async () => {
    const { validateSummary, forecastAgeHours, ensembleAgeHours } = await load();
    const f = copy();
    f.source_fetched_at = { forecast: '2026-12-01T20:00:00Z', ensemble: '2026-11-30T18:00:00Z' };
    const file = validateSummary(f)!;
    expect(forecastAgeHours(file, now)).toBe(4);
    expect(ensembleAgeHours(file, now)).toBe(30);
  });
  it('falls back to the source generation time, else null', async () => {
    const { validateSummary, forecastAgeHours, ensembleAgeHours } = await load();
    const f = copy();
    f.source_fetched_at = { forecast: null, ensemble: null };
    f.source_generated_at = { forecast: '2026-12-01T23:00:00Z', ensemble: null };
    const file = validateSummary(f)!;
    expect(forecastAgeHours(file, now)).toBe(1);
    expect(ensembleAgeHours(file, now)).toBeNull();
    expect(forecastAgeHours(null, now)).toBeNull();
  });
});

describe('freshBehind (the figure a list row gives readScore)', () => {
  it('uses the best cell depth, and the new snow only for files without it', async () => {
    const { freshBehind } = await import('./types');
    expect(freshBehind({ best_powder_depth_cm: 1, new_snow_24h_cm: 0 })).toBe(1);
    expect(freshBehind({ best_powder_depth_cm: 0, new_snow_24h_cm: 3 })).toBe(0);
    expect(freshBehind({ new_snow_24h_cm: 3 })).toBe(3);
    expect(freshBehind({ best_powder_depth_cm: null, new_snow_24h_cm: null })).toBeNull();
  });
});
