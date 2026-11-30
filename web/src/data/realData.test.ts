/**
 * Runs the app's own validators over the pipeline's real files in public/data/.
 * Skipped when that folder has no index.json. Run it alone with: npm run validate-data
 * Every failure names the file and the JSON path, e.g. "resorts/kiroro.json: days[3].cells[5].score: ...".
 */
import { describe, expect, it } from 'vitest';
import { checkDayRun, validateAvalancheFile, validateIndex, validateResortFile } from './validate';

const files = import.meta.glob('../../public/data/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const named = new Map(Object.entries(files).map(([k, v]) => [k.slice(k.indexOf('/data/') + 6), v]));
const index = named.get('index.json');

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
