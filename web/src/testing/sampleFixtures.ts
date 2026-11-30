/** Test-only: the committed sample data, loaded through Vite so no Node typings are needed. */
import { createStore, type Store } from '../state';
import type { IndexFile, ResortFile } from '../data/types';
import { validateIndex, validateResortFile } from '../data/validate';

const files = import.meta.glob('../../public/sample-data/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

export function rawSample(path: string): unknown {
  const key = Object.keys(files).find((k) => k.endsWith(`sample-data/${path}`));
  if (!key) throw new Error(`no sample file ${path}`);
  return structuredClone(files[key]);
}

export function sampleIndex(): IndexFile {
  return validateIndex(rawSample('index.json'));
}

export function sampleResort(id: string): ResortFile {
  return validateResortFile(rawSample(`resorts/${id}.json`));
}

export function sampleStore(): Store {
  const index = sampleIndex();
  const cache = new Map<string, ResortFile>();
  return createStore(index, true, {
    resort: async (id) => {
      let f = cache.get(id);
      if (!f) {
        f = sampleResort(id);
        cache.set(id, f);
      }
      return f;
    },
    terrain: async () => null,
  });
}
