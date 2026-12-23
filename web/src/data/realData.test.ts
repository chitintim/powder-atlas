/**
 * Runs the app's own validators over the pipeline's real files in public/data/. The deploy runs this, sometimes on data
 * built by older code, so it only asks whether the app can READ the files. Whether the figures in different files agree
 * is `npm run check-consistency`.
 * Skipped when that folder has no index.json. Run it alone with: npm run validate-data
 * Every failure names the file and the JSON path, e.g. "resorts/kiroro.json: days[3].cells[5].score: ...".
 */
import { describe, expect, it } from 'vitest';
import { validateSummary } from './summary';
import { validateModel } from './modelFile';
import { checkDayRun, validateAvalancheFile, validateIndex, validateProbabilityFile, validateProbabilityIndex, validateResortFile, validateSlopeIndex, validateTerrain, validateTerrainIndex, validateZoneIndex } from './validate';

const files = import.meta.glob('../../public/data/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const named = new Map(Object.entries(files).map(([k, v]) => [k.slice(k.indexOf('/data/') + 6), v]));
const index = named.get('index.json');
if (index === undefined) console.warn('validate-data: web/public/data/index.json is missing, so no pipeline data was checked. Run the pipeline first.');

const terrainFiles = import.meta.glob('../../public/terrain/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const terrainNamed = new Map(Object.entries(terrainFiles).map(([k, v]) => [k.slice(k.indexOf('/terrain/') + 9), v]));
const slopeFiles = import.meta.glob('../../public/terrain/slope/index.json', { eager: true, import: 'default' }) as Record<string, unknown>;

const zoneFiles = import.meta.glob('../../public/terrain/zones/index.json', { eager: true, import: 'default' }) as Record<string, unknown>;

function check(name: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

describe.skipIf(index === undefined)('real pipeline data in public/data', () => {
  it('index.json validates', () => {
    check('index.json', () => validateIndex(index));
  });

  const ids = index === undefined ? [] : (index as { resorts: { id: string }[] }).resorts.map((r) => r.id);

  it.each(ids)('resorts/%s.json validates', (id) => {
    const raw = named.get(`resorts/${id}.json`);
    if (raw === undefined) throw new Error(`resorts/${id}.json: file is missing`);
    let file!: ReturnType<typeof validateResortFile>;
    check(`resorts/${id}.json`, () => {
      file = validateResortFile(raw);
      expect(file.id).toBe(id);
      checkDayRun(file.days, 'days');
    });
  });

  it.each(ids)('avalanche/%s.json validates', (id) => {
    const raw = named.get(`avalanche/${id}.json`);
    if (raw === undefined) throw new Error(`avalanche/${id}.json: file is missing`);
    check(`avalanche/${id}.json`, () => {
      const file = validateAvalancheFile(raw);
      expect(file.resort_id).toBe(id);
    });
  });
});

// Optional file: nothing is checked when it is not there (data published before it existed has none).
describe.skipIf(named.get('summary.json') === undefined)('summary.json in public/data', () => {
  it('can be read by the app', () => {
    const file = validateSummary(named.get('summary.json'));
    expect(file, 'summary.json: not a version 1 summary file').not.toBeNull();
    expect(Object.keys(file?.resorts ?? {}).length).toBeGreaterThan(0);
  });
});

describe.skipIf(named.get('probability/index.json') === undefined)('ensemble files in public/data/probability', () => {
  const pindex = named.get('probability/index.json');
  const pids = [...named.keys()].filter((k) => /^probability\/(?!index)/.test(k)).map((k) => k.slice(12).replace(/\.json$/, ''));
  it('probability/index.json validates', () => {
    check('probability/index.json', () => validateProbabilityIndex(pindex));
  });
  it.each(pids)('probability/%s.json validates', (id) => {
    check(`probability/${id}.json`, () => {
      expect(validateProbabilityFile(named.get(`probability/${id}.json`)).resort_id).toBe(id);
    });
  });
});

describe('terrain files in public/terrain', () => {
  it('terrain/index.json validates', () => {
    const raw = terrainNamed.get('index.json');
    expect(raw).toBeDefined();
    check('terrain/index.json', () => validateTerrainIndex(raw));
  });
  const ids = [...terrainNamed.keys()].filter((k) => k !== 'index.json').map((k) => k.replace(/\.json$/, ''));
  it.each(ids)('terrain/%s.json validates', (id) => {
    check(`terrain/${id}.json`, () => expect(validateTerrain(terrainNamed.get(`${id}.json`)).id).toBe(id));
  });
  it('terrain/slope/index.json validates', () => {
    const raw = Object.values(slopeFiles)[0];
    expect(raw).toBeDefined();
    check('terrain/slope/index.json', () => validateSlopeIndex(raw));
  });
  // The powder-map zone rasters are optional: the page runs without them. When the file exists, every entry must be readable.
  it.skipIf(Object.keys(zoneFiles).length === 0)('terrain/zones/index.json validates and keeps every resort', () => {
    const raw = Object.values(zoneFiles)[0] as { resorts?: Record<string, unknown> };
    check('terrain/zones/index.json', () => {
      const idx = validateZoneIndex(raw);
      expect(Object.keys(idx.resorts).sort()).toEqual(Object.keys(raw.resorts ?? raw).sort());
    });
  });
});

describe.skipIf(named.get('model.json') === undefined)('model.json in public/data', () => {
  it('validates and describes six parts', () => {
    let m!: ReturnType<typeof validateModel>;
    check('model.json', () => {
      m = validateModel(named.get('model.json'));
    });
    expect(m.components).toHaveLength(6);
    expect(m.densityRules.every((r) => r.lines.length > 0)).toBe(true);
  });
});
