import { describe, expect, it } from 'vitest';
import { rawProbability, rawSample } from '../testing/sampleFixtures';
import { DataValidationError, validateProbabilityFile, validateResortFile } from './validate';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const resort = (id = 'chamonix'): Json => rawSample(`resorts/${id}.json`) as Json;
const prob = (id = 'chamonix'): Json => rawProbability(id) as Json;

describe('ground depth on the band summary (optional)', () => {
  it('reads the fields from the sample files, with the French bulletin and the model cell elsewhere', () => {
    const fr = validateResortFile(resort('chamonix')).days[3]?.bands_summary[0];
    expect(fr?.ground_depth_source).toBe('bulletin');
    expect(typeof fr?.ground_depth_cm).toBe('number');
    expect(fr?.ground_depth_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const jp = validateResortFile(resort('kiroro')).days[3]?.bands_summary;
    expect(jp?.map((b) => b.ground_depth_source)).toEqual(['model cell', 'model cell', 'model cell']);
    expect(new Set(jp?.map((b) => b.ground_depth_cm)).size).toBe(1);
  });
  it('accepts files that do not have them', () => {
    const f = resort();
    for (const d of f.days) for (const b of d.bands_summary) for (const k of ['ground_depth_cm', 'ground_depth_source', 'ground_depth_date']) delete b[k];
    const out = validateResortFile(f);
    expect('ground_depth_cm' in (out.days[0]?.bands_summary[0] ?? {})).toBe(false);
  });
  it('accepts null as "no evidence" and rejects bad values with a path', () => {
    const f = resort();
    f.days[0].bands_summary[0].ground_depth_cm = null;
    f.days[0].bands_summary[0].ground_depth_source = 'none';
    f.days[0].bands_summary[0].ground_depth_date = null;
    expect(validateResortFile(f).days[0]?.bands_summary[0]?.ground_depth_source).toBe('none');
    const bad = [
      ['ground_depth_cm', -5],
      ['ground_depth_cm', 'deep'],
      ['ground_depth_source', 'guess'],
      ['ground_depth_date', '18 Dec'],
    ] as const;
    for (const [k, v] of bad) {
      const g = resort();
      g.days[1].bands_summary[2][k] = v;
      expect(() => validateResortFile(g), k).toThrow(new RegExp(`days\\[1\\]\\.bands_summary\\[2\\]\\.${k}`));
    }
  });
});

describe('ensemble extras on the probability file (optional)', () => {
  it('reads the sample fields', () => {
    const f = validateProbabilityFile(prob());
    const b = f.days[0]?.per_band[1];
    expect(b?.p_cold_all_day).toBeGreaterThanOrEqual(0);
    expect(b?.precip_24h_mm?.p10).toBeLessThanOrEqual(b?.precip_24h_mm?.p90 ?? 0);
    expect(typeof b?.precip_spread_mm).toBe('number');
    expect(typeof f.model.grid_cell_elevation_m).toBe('number');
  });
  it('accepts a file without them', () => {
    const f = prob();
    delete f.model.grid_cell_elevation_m;
    for (const d of f.days) for (const b of d.per_band) for (const k of ['p_cold_all_day', 'precip_24h_mm', 'precip_spread_mm']) delete b[k];
    const out = validateProbabilityFile(f);
    expect('p_cold_all_day' in (out.days[0]?.per_band[0] ?? {})).toBe(false);
    expect('grid_cell_elevation_m' in out.model).toBe(false);
  });
  it('rejects bad values with a path', () => {
    const cases: [(f: Json) => void, RegExp][] = [
      [(f) => (f.days[0].per_band[0].p_cold_all_day = 1.4), /per_band\[0\]\.p_cold_all_day/],
      [(f) => (f.days[0].per_band[0].precip_24h_mm = { p10: 3, p50: 2, p90: 4 }), /precip_24h_mm.*p10 <= p50 <= p90/],
      [(f) => (f.days[0].per_band[0].precip_24h_mm = { p10: 1, p50: 2 }), /precip_24h_mm\.p90/],
      [(f) => (f.days[0].per_band[0].precip_spread_mm = -1), /precip_spread_mm/],
      [(f) => (f.model.grid_cell_elevation_m = 'high'), /model\.grid_cell_elevation_m/],
    ];
    for (const [mutate, re] of cases) {
      const f = prob();
      mutate(f);
      expect(() => validateProbabilityFile(f)).toThrow(DataValidationError);
      expect(() => validateProbabilityFile(f)).toThrow(re);
    }
  });
});

// One real file, when the (git-ignored) pipeline output is present on this machine.
const real = import.meta.glob('../../public/data/{resorts,probability}/chamonix.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const realResort = Object.entries(real).find(([k]) => k.includes('/resorts/'))?.[1];
const realProb = Object.entries(real).find(([k]) => k.includes('/probability/'))?.[1];

describe.skipIf(realResort === undefined || realProb === undefined)('against a real file in public/data', () => {
  it('validates and exposes the new fields', () => {
    const r = validateResortFile(realResort);
    const b = r.days[0]?.bands_summary[0];
    expect(['bulletin', 'model cell', 'none']).toContain(b?.ground_depth_source);
    expect(typeof b?.ground_depth_cm).toBe('number');
    const p = validateProbabilityFile(realProb);
    expect(typeof p.model.grid_cell_elevation_m).toBe('number');
    expect(typeof p.days[0]?.per_band[0]?.p_cold_all_day).toBe('number');
  });
});
