import { describe, expect, it } from 'vitest';
import { rawProbability, rawSample } from '../testing/sampleFixtures';
import { loadProbability, loadProbabilityIndex, type FetchLike } from './load';
import { createStore } from '../state';
import { sampleIndex } from '../testing/sampleFixtures';
import { DataValidationError, validateProbabilityFile, validateProbabilityIndex } from './validate';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const file = (): Json => rawProbability('kiroro') as Json;

describe('validateProbabilityFile', () => {
  it('accepts the synthetic sample files', () => {
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) expect(validateProbabilityFile(rawProbability(id)).resort_id).toBe(id);
  });
  it('rejects a "0 %" or "100 %" display string, and values that are not multiples of 5', () => {
    for (const bad of ['0 %', '100 %', '12 %', '25%', 'none']) {
      const f = file();
      f.days[1].per_band[0].display.p_ge_5cm = bad;
      expect(() => validateProbabilityFile(f), bad).toThrow(/days\[1\]\.per_band\[0\]\.display\.p_ge_5cm/);
    }
    const ok = file();
    ok.days[0].per_band[0].display.p_rain = '> 95 %';
    expect(validateProbabilityFile(ok)).toBeDefined();
  });
  it('rejects a fraction outside 0..1', () => {
    const f = file();
    f.days[0].per_band[1].p_ge_5cm = 1.2;
    expect(() => validateProbabilityFile(f)).toThrow(/p_ge_5cm.*from 0 to 1/);
    const g = file();
    g.days[0].per_band[1].p_rain = -0.1;
    expect(() => validateProbabilityFile(g)).toThrow(DataValidationError);
  });
  it('rejects n_members that is not a positive whole number, or exceeds the model', () => {
    for (const bad of [0, -3, 2.5, 52]) {
      const f = file();
      f.days[0].per_band[0].n_members = bad;
      expect(() => validateProbabilityFile(f), String(bad)).toThrow(/n_members/);
    }
  });
  it('rejects inconsistent shares and ranges', () => {
    const f = file();
    f.days[0].per_band[0].p_ge_30cm = 0.9;
    f.days[0].per_band[0].p_ge_15cm = 0.1;
    expect(() => validateProbabilityFile(f)).toThrow(/p_ge_30cm <= p_ge_15cm/);
    const g = file();
    g.days[0].per_band[0].new_snow_cm = { p10: 9, p50: 5, p90: 12 };
    expect(() => validateProbabilityFile(g)).toThrow(/p10 <= p50 <= p90/);
  });
  it('accepts a first day of kind "forecast" (US resorts in their local evening have no "today"), and keeps the days that exist', () => {
    const a = file();
    a.days[0].kind = 'forecast';
    const v = validateProbabilityFile(a);
    expect(v.days.map((d) => d.kind)[0]).toBe('forecast');
    expect(v.days.length).toBe(a.days.length);
    // The first day may be dropped altogether: the file then starts at the next date.
    const b = file();
    b.days.shift();
    b.days[0].kind = 'forecast';
    expect(validateProbabilityFile(b).days[0]?.date).toBe(b.days[0].date);
  });
  it('rejects a "today" that is not first, skipped dates and a past kind', () => {
    const t = file();
    t.days[1].kind = 'today';
    expect(() => validateProbabilityFile(t)).toThrow(/days\[1\]\.kind/);
    const b = file();
    b.days[2].date = '2026-12-09';
    expect(() => validateProbabilityFile(b)).toThrow(/days\[2\]\.date/);
    const c = file();
    c.days[1].kind = 'past';
    expect(() => validateProbabilityFile(c)).toThrow(/days\[1\]\.kind/);
  });
  it('rejects missing notes, a wrong version and bands out of order', () => {
    const a = file();
    a.notes = [];
    expect(() => validateProbabilityFile(a)).toThrow(/notes/);
    const b = file();
    b.schema_version = 2;
    expect(() => validateProbabilityFile(b)).toThrow(/version/);
    const c = file();
    c.days[0].per_band.reverse();
    expect(() => validateProbabilityFile(c)).toThrow(/per_band/);
  });
});

describe('optional fields of newer files', () => {
  it('reads fetched_at, run_age_hours and display_p_powder_day, and still accepts files without them', () => {
    const f = file();
    f.fetched_at = '2026-11-30T17:03:00Z';
    f.run_age_hours = 5.5;
    expect(validateProbabilityFile(f).run_age_hours).toBe(5.5);
    delete f.fetched_at;
    delete f.run_age_hours;
    expect(validateProbabilityFile(f).fetched_at).toBeNull();
    const i = rawSample('probability/index.json') as Json;
    i.resorts.kiroro.days[0].display_p_powder_day = '35 %';
    expect(validateProbabilityIndex(i).resorts['kiroro']?.[0]?.display_p_powder_day).toBe('35 %');
    i.resorts.kiroro.days[0].display_p_powder_day = '37 %';
    expect(() => validateProbabilityIndex(i)).toThrow(/display_p_powder_day/);
  });
});

describe('validateProbabilityIndex', () => {
  it('accepts the sample index and rejects bad fractions, band and gaps', () => {
    expect(Object.keys(validateProbabilityIndex(rawSample('probability/index.json')).resorts)).toContain('kiroro');
    const a = rawSample('probability/index.json') as Json;
    a.resorts.kiroro.days[0].p_powder_day = 1.2;
    expect(() => validateProbabilityIndex(a)).toThrow(/p_powder_day/);
    const b = rawSample('probability/index.json') as Json;
    b.band = 'top';
    expect(() => validateProbabilityIndex(b)).toThrow(/band/);
    const c = rawSample('probability/index.json') as Json;
    c.resorts.kiroro.days[1].date = '2026-12-20';
    expect(() => validateProbabilityIndex(c)).toThrow(/date/);
  });
});

describe('loading the ensemble files', () => {
  const respond = (status: number, body: string): Response => new Response(body, { status, headers: { 'content-type': 'application/json' } });
  const urls: string[] = [];
  const f: FetchLike = async (url) => {
    urls.push(url);
    if (url.endsWith('sample-data/probability/kiroro.json')) return respond(200, JSON.stringify(rawProbability('kiroro')));
    return respond(404, 'not found');
  };
  it('a missing file is null, never an error, and production never asks for sample paths', async () => {
    urls.length = 0;
    expect(await loadProbability('kiroro', false, f)).toBeNull();
    expect(await loadProbabilityIndex(false, f)).toBeNull();
    expect(urls.every((u) => !u.includes('sample-data'))).toBe(true);
    expect(urls.some((u) => u.endsWith('data/probability/kiroro.json'))).toBe(true);
  });
  it('sample mode reads the sample file, and a file for another resort is refused', async () => {
    expect((await loadProbability('kiroro', true, f))?.resort_id).toBe('kiroro');
    const g: FetchLike = async () => respond(200, JSON.stringify(rawProbability('kiroro')));
    await expect(loadProbability('hakuba', true, g)).rejects.toThrow(/says it is/);
  });
  it('the store turns a missing or broken file into null', async () => {
    const warn = (await import('vitest')).vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad: FetchLike = async () => respond(200, JSON.stringify({ schema_version: 1 }));
    const store = createStore(sampleIndex(), false, {}, bad);
    expect(await store.getProbability('kiroro')).toBeNull();
    expect(await store.getProbabilityIndex()).toBeNull();
    const none = createStore(sampleIndex(), false, {}, async () => respond(404, 'x'));
    expect(await none.getProbability('kiroro')).toBeNull();
    warn.mockRestore();
  });
});
