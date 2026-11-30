import { describe, expect, it } from 'vitest';
import { rawSample } from '../testing/sampleFixtures';
import { DataValidationError, validateIndex, validateResortFile, validateTerrain } from './validate';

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
