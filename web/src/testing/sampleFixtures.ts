/** Test-only: the committed sample data, loaded through Vite so no Node typings are needed. */
import { createStore, type Store, type StoreLoaders } from '../state';
import type { AvalancheFile, IndexFile, ProbabilityFile, ProbabilityIndex, ResortFile, TerrainFile, TerrainIndex } from '../data/types';
import { validateAvalancheFile, validateIndex, validateProbabilityFile, validateProbabilityIndex, validateResortFile, validateTerrain, validateTerrainIndex } from '../data/validate';

const files = import.meta.glob('../../dev-data/sample-data/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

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

/** The sample store; `override` replaces single loaders (a missing ensemble file, say). */
export function sampleStore(override: StoreLoaders = {}): Store {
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
    avalanche: async (id) => sampleAvalanche(id),
    terrainIndex: async () => null,
    probability: async (id) => sampleProbability(id),
    probabilityIndex: async () => sampleProbabilityIndex(),
    ...override,
  });
}

const terrainFiles = import.meta.glob('../../public/terrain/{kiroro,hakkoda,index}.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/** A committed terrain file (kiroro, hakkoda) or the terrain index (`index`), as raw JSON. */
export function rawTerrain(name: 'kiroro' | 'hakkoda' | 'index'): unknown {
  const key = Object.keys(terrainFiles).find((k) => k.endsWith(`terrain/${name}.json`));
  if (!key) throw new Error(`no terrain file ${name}`);
  return structuredClone(terrainFiles[key]);
}

export function sampleTerrain(name: 'kiroro' | 'hakkoda' = 'kiroro'): TerrainFile {
  return validateTerrain(rawTerrain(name));
}

export function sampleTerrainIndex(): TerrainIndex {
  return validateTerrainIndex(rawTerrain('index'));
}

/** Raw synthetic avalanche file: val-disere (current), chamonix (expired), hakuba (link_only), kiroro (no_official_bulletin). */
export function rawAvalanche(id: string): unknown {
  return rawSample(`avalanche/${id}.json`);
}

export function sampleAvalanche(id: string): AvalancheFile {
  return validateAvalancheFile(rawAvalanche(id));
}

/** Synthetic ensemble file (from scripts/make-sample-data.mjs) for kiroro, hakuba, val-disere or chamonix. */
export function rawProbability(id: string): unknown {
  return rawSample(`probability/${id}.json`);
}

export function sampleProbability(id: string): ProbabilityFile {
  return validateProbabilityFile(rawProbability(id));
}

export function sampleProbabilityIndex(): ProbabilityIndex {
  return validateProbabilityIndex(rawSample('probability/index.json'));
}
