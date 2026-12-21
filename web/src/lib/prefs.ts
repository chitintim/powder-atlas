/**
 * The visitor's preferences, kept in this browser only (one versioned localStorage key, no account, nothing sent anywhere).
 * Every storage access is guarded: storage can be missing, full or blocked, and the app then keeps the choices in memory.
 * Views are rebuilt only when the route changes, so a view that shows units or a favourite star calls `subscribe`
 * in its create function and the returned function in `destroy()`.
 */
export interface Units {
  snow: 'cm' | 'in';
  temp: 'c' | 'f';
  wind: 'kmh' | 'mph';
  length: 'm' | 'ft';
}

export interface Prefs {
  units: Units;
  /** Resort ids, oldest first. */
  favourites: string[];
  lastRegion: string | null;
  installDismissed: boolean;
}

/** What `setPrefs` takes: any subset, and `units` may itself be partial. */
export interface PrefsPatch {
  units?: Partial<Units>;
  favourites?: string[];
  lastRegion?: string | null;
  installDismissed?: boolean;
}

export const PREFS_KEY = 'powder-atlas.prefs.v1';
export const DEFAULT_UNITS: Readonly<Units> = { snow: 'cm', temp: 'c', wind: 'kmh', length: 'm' };
export const MAX_FAVOURITES = 200;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function defaults(): Prefs {
  return { units: { ...DEFAULT_UNITS }, favourites: [], lastRegion: null, installDismissed: false };
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((a) => a === v) ?? fallback;
}

function cleanIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) if (typeof x === 'string' && /^[a-z0-9-]+$/.test(x) && !out.includes(x)) out.push(x);
  return out.slice(0, MAX_FAVOURITES);
}

/** Turns anything (a stored value, a patch merged over the current state) into a valid Prefs. */
function normalise(o: Record<string, unknown>): Prefs {
  const u = (o.units && typeof o.units === 'object' ? o.units : {}) as Record<string, unknown>;
  return {
    units: {
      snow: pick(u.snow, ['cm', 'in'], DEFAULT_UNITS.snow),
      temp: pick(u.temp, ['c', 'f'], DEFAULT_UNITS.temp),
      wind: pick(u.wind, ['kmh', 'mph'], DEFAULT_UNITS.wind),
      length: pick(u.length, ['m', 'ft'], DEFAULT_UNITS.length),
    },
    favourites: cleanIds(o.favourites),
    lastRegion: typeof o.lastRegion === 'string' && o.lastRegion !== '' ? o.lastRegion : null,
    installDismissed: o.installDismissed === true,
  };
}

function read(storage: StorageLike | null): Prefs {
  try {
    const raw = storage?.getItem(PREFS_KEY);
    if (!raw) return defaults();
    const o = JSON.parse(raw) as unknown;
    return o && typeof o === 'object' ? normalise(o as Record<string, unknown>) : defaults();
  } catch {
    return defaults();
  }
}

let current: Prefs | null = null;
const listeners = new Set<(p: Readonly<Prefs>) => void>();

function state(): Prefs {
  current ??= read(defaultStorage());
  return current;
}

function snapshot(p: Prefs): Readonly<Prefs> {
  return Object.freeze({ ...p, units: Object.freeze({ ...p.units }), favourites: Object.freeze([...p.favourites]) as string[] });
}

function notify(): void {
  const snap = snapshot(state());
  for (const fn of [...listeners]) {
    try {
      fn(snap);
    } catch {
      // One bad listener must not stop the others.
    }
  }
}

/** The current preferences (a frozen copy: change them with `setPrefs`). */
export function getPrefs(): Readonly<Prefs> {
  return snapshot(state());
}

/** Merge a change, store it, and tell subscribers (only when something actually changed). */
export function setPrefs(patch: PrefsPatch): void {
  const now = state();
  const merged = normalise({
    units: { ...now.units, ...(patch.units ?? {}) },
    favourites: patch.favourites ?? now.favourites,
    lastRegion: patch.lastRegion === undefined ? now.lastRegion : patch.lastRegion,
    installDismissed: patch.installDismissed ?? now.installDismissed,
  });
  if (JSON.stringify(merged) === JSON.stringify(now)) return;
  current = merged;
  try {
    defaultStorage()?.setItem(PREFS_KEY, JSON.stringify(merged));
  } catch {
    // Storage is full or blocked: the choice still holds for this visit.
  }
  notify();
}

/** Call `fn` after every change. Returns the function that stops it: call that in the view's `destroy()`. */
export function subscribe(fn: (p: Readonly<Prefs>) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function isFavourite(id: string): boolean {
  return state().favourites.includes(id);
}

/** Adds or removes a resort; returns true when it is a favourite afterwards. Ignores ids that are not plain slugs. */
export function toggleFavourite(id: string): boolean {
  if (!/^[a-z0-9-]+$/.test(id)) return false;
  const favs = state().favourites;
  if (favs.includes(id)) {
    setPrefs({ favourites: favs.filter((f) => f !== id) });
    return false;
  }
  setPrefs({ favourites: [...favs, id] });
  return isFavourite(id);
}

/** Re-read storage (tests, and another tab having written); notifies subscribers. */
export function reloadPrefs(): void {
  current = read(defaultStorage());
  notify();
}
