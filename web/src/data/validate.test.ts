import { describe, expect, it } from 'vitest';
import { rawSample, rawTerrain } from '../testing/sampleFixtures';
import { COMPONENT_KEYS } from './types';
import { DataValidationError, validateIndex, validateResortFile, validateTerrain, validateTerrainIndex } from './validate';

const IDS = ['kiroro', 'hakuba', 'val-disere', 'chamonix'];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const resort = (id = 'kiroro') => rawSample(`resorts/${id}.json`) as Json;

function expectError(fn: () => unknown, fragment: string): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DataValidationError);
    expect((e as Error).message).toContain(fragment);
    return;
  }
  throw new Error('expected a DataValidationError');
}

describe('sample data is accepted', () => {
  it('index', () => {
    const idx = validateIndex(rawSample('index.json'));
    expect(idx.resorts.map((r) => r.id)).toEqual(IDS);
    expect(idx.resorts.every((r) => r.outlook.length === 10)).toBe(true);
  });
  it.each(IDS)('resort file %s', (id) => {
    const f = validateResortFile(resort(id));
    expect(f.days).toHaveLength(10);
    expect(f.days.filter((d) => d.kind === 'today')).toHaveLength(1);
    expect(f.days.every((d) => d.cells.length === 24)).toBe(true);
    expect(f.hourly.time.length).toBe(240);
  });
});

describe('malformed files are rejected with a readable path', () => {
  it('wrong schema version', () => {
    const f = resort();
    f.schema_version = 2;
    expectError(() => validateResortFile(f), 'schema_version');
  });
  it('23 cells', () => {
    const f = resort();
    f.days[2].cells.pop();
    expectError(() => validateResortFile(f), 'days[2].cells: expected 24 cells');
  });
  it('unknown class name', () => {
    const f = resort();
    f.days[0].cells[5].class = 'slush';
    expectError(() => validateResortFile(f), 'days[0].cells[5].class');
  });
  it('unknown flag', () => {
    const f = resort();
    f.days[0].cells[5].flags = ['spooky'];
    expectError(() => validateResortFile(f), 'flags[0]');
  });
  it('score that is not the product of the components', () => {
    const f = resort();
    const c = f.days[1].cells[3];
    c.score = Math.min(100, c.score + 7);
    expectError(() => validateResortFile(f), 'does not match the product');
  });
  it('score off by one is tolerated (rounded components)', () => {
    const f = resort();
    const c = f.days[1].cells[3];
    c.score = c.score + 1;
    expect(() => validateResortFile(f)).not.toThrow();
  });
  it('component outside 0..1', () => {
    const f = resort();
    f.days[0].cells[0].components.wind = 1.4;
    expectError(() => validateResortFile(f), 'components.wind');
  });
  it('cells out of order', () => {
    const f = resort();
    const cells = f.days[0].cells;
    [cells[0], cells[1]] = [cells[1], cells[0]];
    expectError(() => validateResortFile(f), 'expected base N here');
  });
  it('NaN-like text where a number is expected', () => {
    const f = resort();
    f.days[0].bands_summary[0].temp_min_c = 'cold';
    expectError(() => validateResortFile(f), 'temp_min_c');
  });
  it('hourly arrays of the wrong length', () => {
    const f = resort();
    f.hourly.bands.top.temp_c.pop();
    expectError(() => validateResortFile(f), 'hourly.bands.top.temp_c');
  });
  it('hourly time without an offset', () => {
    const f = resort();
    f.hourly.time[0] = '2026-11-27T00:00';
    expectError(() => validateResortFile(f), 'hourly.time[0]');
  });
  it('index with 9 outlook days', () => {
    const i = rawSample('index.json') as Json;
    i.resorts[0].outlook.pop();
    expectError(() => validateIndex(i), 'expected 10 days');
  });
  it('missing values (null) are fine', () => {
    const f = resort();
    f.days[0].bands_summary[0].wind_max_kmh = null;
    f.hourly.bands.mid.snowfall_cm[3] = null;
    expect(() => validateResortFile(f)).not.toThrow();
  });
  it('not an object', () => {
    expectError(() => validateIndex('nope'), 'expected an object');
  });
});

describe('terrain files', () => {
  const good = {
    schema_version: 1,
    id: 'kiroro',
    attribution: ['x'],
    runs: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[140.9, 43.0]] }, properties: { id: 'way/1', name: 'A', difficulty: 'advanced', piste_type: 'downhill', grooming: null, length_m: 100, elev_min_m: 1, elev_max_m: 2, slope_mean_deg: 20, slope_max_deg: 30, aspect: 'NE', band: 'mid' } },
      ],
    },
    lifts: { type: 'FeatureCollection', features: [] },
  };
  it('accepts a good file', () => {
    expect(validateTerrain(good).runs.features).toHaveLength(1);
  });
  it('rejects an unknown aspect', () => {
    const bad = structuredClone(good);
    (bad.runs.features[0] as Json).properties.aspect = 'up';
    expectError(() => validateTerrain(bad), 'aspect');
  });
});

describe('contract catch-up', () => {
  it('index outlook entries carry kind, and it is required', () => {
    const raw = rawSample('index.json') as Json;
    expect(raw.resorts[0].outlook.map((o: Json) => o.kind)).toEqual(['past', 'past', 'past', 'today', 'forecast', 'forecast', 'forecast', 'forecast', 'forecast', 'forecast']);
    const idx = validateIndex(raw);
    expect(idx.resorts[0]?.outlook[3]?.kind).toBe('today');
    delete raw.resorts[0].outlook[2].kind;
    expectError(() => validateIndex(raw), 'outlook[2].kind');
  });
  it('rejects an unknown kind and kinds that differ between resorts', () => {
    const raw = rawSample('index.json') as Json;
    raw.resorts[1].outlook[4].kind = 'today';
    expectError(() => validateIndex(raw), 'kinds differ');
    const raw2 = rawSample('index.json') as Json;
    raw2.resorts[0].outlook[0].kind = 'yesterday';
    expectError(() => validateIndex(raw2), 'outlook[0].kind');
  });
  it('sample components have at most 3 decimals and score is exactly round(100 x product)', () => {
    for (const id of IDS) {
      const f = resort(id);
      for (const d of f.days) {
        for (const c of d.cells) {
          let product = 1;
          for (const k of COMPONENT_KEYS) {
            const v = c.components[k] as number;
            expect(Math.abs(Math.round(v * 1000) - v * 1000)).toBeLessThan(1e-6);
            product *= v;
          }
          expect(c.score).toBe(Math.round(100 * product));
        }
      }
    }
  });
  it('keeps the +-1 tolerance for the real pipeline', () => {
    const f = resort();
    const c = f.days[3].cells[0];
    const product = COMPONENT_KEYS.reduce((p: number, k) => p * c.components[k], 1);
    c.score = Math.round(100 * product) + 1;
    expect(() => validateResortFile(f)).not.toThrow();
    c.score = Math.round(100 * product) + 2;
    expectError(() => validateResortFile(f), 'does not match');
  });
});

describe('terrain index', () => {
  it('accepts the committed file', () => {
    const idx = validateTerrainIndex(rawTerrain('index'));
    expect(Object.keys(idx.resorts).length).toBeGreaterThan(30);
    expect(idx.resorts.kiroro?.camera?.pitch).toBe(60);
    expect(idx.resorts.kiroro?.bbox).toHaveLength(4);
    expect(idx.resorts.hakkoda?.coverage).toBe('sparse OSM data');
  });
  it('rejects a bad camera or bbox', () => {
    const raw = rawTerrain('index') as Json;
    raw.resorts.kiroro.bbox = [1, 2, 3];
    expectError(() => validateTerrainIndex(raw), 'bbox');
    const raw2 = rawTerrain('index') as Json;
    raw2.resorts.kiroro.camera.center = 'here';
    expectError(() => validateTerrainIndex(raw2), 'camera.center');
  });
  it('the committed kiroro terrain file validates', () => {
    expect(validateTerrain(rawTerrain('kiroro')).runs.features.length).toBeGreaterThan(10);
  });
});
