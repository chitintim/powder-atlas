/**
 * Runs the app's own validators over the pipeline's real files in public/data/.
 * Skipped when that folder has no index.json. Run it alone with: npm run validate-data
 * Every failure names the file and the JSON path, e.g. "resorts/kiroro.json: days[3].cells[5].score: ...".
 */
import { describe, expect, it } from 'vitest';
import { displayPct } from '../lib/ensemble';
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

  it.each(ids)('resorts/%s.json validates and matches the index', (id) => {
    const raw = named.get(`resorts/${id}.json`);
    if (raw === undefined) throw new Error(`resorts/${id}.json: file is missing`);
    let file!: ReturnType<typeof validateResortFile>;
    check(`resorts/${id}.json`, () => {
      file = validateResortFile(raw);
      expect(file.id).toBe(id);
      const entry = validateIndex(index).resorts.find((r) => r.id === id);
      expect(entry).toBeDefined();
      // Contract: the index outlook has the same dates, order and kinds as the resort file.
      expect(entry?.outlook.map((o) => `${o.date} ${o.kind}`)).toEqual(file.days.map((d) => `${d.date} ${d.kind}`));
      // The index summary must agree with the resort file it summarises.
      entry?.outlook.forEach((o, i) => {
        const day = file.days[i];
        const best = Math.max(...(day?.cells.map((c) => c.score) ?? [0]));
        expect(o.best_score, `${id} outlook[${i}].best_score`).toBe(best);
      });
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

describe.skipIf(named.get('probability/index.json') === undefined)('ensemble files in public/data/probability', () => {
  const pindex = named.get('probability/index.json');
  const pindexValid = pindex === undefined ? null : validateProbabilityIndex(pindex);
  const pids = [...named.keys()].filter((k) => /^probability\/(?!index)/.test(k)).map((k) => k.slice(12).replace(/\.json$/, ''));
  it('probability/index.json validates', () => {
    check('probability/index.json', () => validateProbabilityIndex(pindex));
  });
  it.each(pids)('probability/%s.json validates and agrees with the index', (id) => {
    check(`probability/${id}.json`, () => {
      const file = validateProbabilityFile(named.get(`probability/${id}.json`));
      expect(file.resort_id).toBe(id);
      const idx = pindexValid?.resorts[id];
      expect(idx?.map((d) => d.date)).toEqual(file.days.map((d) => d.date));
      // The home tag rounds the index fractions itself: it must give the file's own strings.
      idx?.forEach((d, i) => {
        const mid = file.days[i]?.per_band.find((b) => b.band === 'mid');
        expect(displayPct(d.p_powder_day), `${id} day ${i}`).toBe(mid?.display.p_powder_day);
      });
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
