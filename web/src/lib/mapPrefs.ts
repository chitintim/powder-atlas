/** Map layer choices that survive a reload. Kept in localStorage, never in the URL. Every access is guarded: storage can be missing or throw. */
export type RunColourMode = 'score' | 'difficulty';

export interface MapPrefs {
  powder: boolean;
  slope: boolean;
  runs: boolean;
  lifts: boolean;
  runColour: RunColourMode;
}

export const DEFAULT_PREFS: MapPrefs = { powder: true, slope: false, runs: true, lifts: true, runColour: 'score' };
export const PREFS_KEY = 'powder-atlas.map-layers.v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadPrefs(storage: StorageLike | null = defaultStorage()): MapPrefs {
  try {
    const raw = storage?.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const o = JSON.parse(raw) as Record<string, unknown>;
    const bool = (k: 'powder' | 'slope' | 'runs' | 'lifts') => (typeof o[k] === 'boolean' ? (o[k] as boolean) : DEFAULT_PREFS[k]);
    return { powder: bool('powder'), slope: bool('slope'), runs: bool('runs'), lifts: bool('lifts'), runColour: o.runColour === 'difficulty' ? 'difficulty' : 'score' };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: MapPrefs, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or a full disk: the choice just does not persist.
  }
}
