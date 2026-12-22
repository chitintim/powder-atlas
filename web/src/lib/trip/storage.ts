/**
 * Default rules and saving them. The rules are kept in localStorage only; nothing is sent anywhere.
 * Reads and writes are wrapped: private windows and blocked storage must not break the page.
 */
import { DEFAULT_BUFFERS, DEFAULT_CONNECTION_EXTRA_MIN, DEFAULT_LIFT_CLOSE, DEFAULT_LIFT_OPEN, defaultMaxDriveMin, DEFAULT_MIN_SKI_DAYS, DEFAULT_WINTER_DRIVE_FACTOR } from './assumptions';
import { LONDON_ID, findOrigin, originFields } from './origins';
import type { OriginOverrides, TransfersFile, TripBuffers, TripRules } from './types';
import { defaultWeekendWindow, parseHm, parseLocalDateTime } from './zones';

/** Version 2 keeps the origin and one set of flight and train numbers per origin. */
export const STORAGE_KEY = 'powder-atlas.trip-rules.v2';
/** The first version had one origin (London). Read once to migrate; removed when the rules are cleared. */
export const STORAGE_KEY_V1 = 'powder-atlas.trip-rules.v1';

type OriginSource = Pick<TransfersFile, 'origins' | 'airports' | 'rail_hubs' | 'originsData'>;

/** Rules for one origin (London unless the data says otherwise), with the coming weekend as the dates. */
export function defaultRules(nowMs: number, t: Pick<TransfersFile, 'origins' | 'airports'> & Partial<Pick<TransfersFile, 'rail_hubs' | 'originsData'>>, originId?: string): TripRules {
  const src: OriginSource = { origins: t.origins, airports: t.airports, rail_hubs: t.rail_hubs ?? {}, originsData: t.originsData ?? null };
  const f = originFields(src, originId);
  return {
    originId: f.originId,
    originKind: f.originKind,
    localStarts: f.localStarts,
    localStartMin: f.localStartMin,
    originAirports: f.originAirports,
    originTz: f.originTz,
    originLabel: f.originLabel,
    ...defaultWeekendWindow(nowMs, f.originTz),
    buffers: { ...DEFAULT_BUFFERS, homeToAirportMin: f.homeToAirportMin },
    maxDriveMin: defaultMaxDriveMin(f.originKind),
    maxDoorToSlopesMin: null,
    winterDriveFactor: DEFAULT_WINTER_DRIVE_FACTOR,
    liftOpen: DEFAULT_LIFT_OPEN,
    liftClose: DEFAULT_LIFT_CLOSE,
    assumedFlightMin: {},
    railMin: {},
    assumeConnections: true,
    connectionExtraMin: t.originsData?.connectionExtraMin ?? DEFAULT_CONNECTION_EXTRA_MIN,
    byOrigin: {},
    includeWinterFlaggedRoutes: false,
    minSkiDays: DEFAULT_MIN_SKI_DAYS,
  };
}

function num(v: unknown, min: number, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
}

function record(v: unknown, min: number, max: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const n = num(x, min, max);
      if (/^[A-Za-z:-]{2,24}$/.test(k) && n !== null) out[k] = n;
    }
  }
  return out;
}

function overridesOf(v: unknown): OriginOverrides {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const home = num(o['homeToAirportMin'], 0, 1440);
  const drive = num(o['maxDriveMin'], 1, 1440);
  return { assumedFlightMin: record(o['assumedFlightMin'], 1, 3000), railMin: record(o['railMin'], 1, 3000), ...(home !== null ? { homeToAirportMin: home } : {}), ...(drive !== null ? { maxDriveMin: drive } : {}) };
}

/**
 * Merges saved values over the defaults, dropping anything malformed. Dates that are already past are replaced by the
 * coming weekend, because a trip in the past has no forecast.
 *
 * `t` (optional) lets a saved origin other than the default come back. Flight and train numbers belong to the origin
 * they were typed for: those saved at the top level are the saved origin's, and are put aside if that origin is gone.
 * A version 1 save (London only, no `originId`) is read as London's.
 */
export function sanitizeRules(saved: unknown, defaults: TripRules, nowMs: number, t?: Pick<TransfersFile, 'origins' | 'airports' | 'rail_hubs' | 'originsData'>): TripRules {
  if (!saved || typeof saved !== 'object') return defaults;
  const s = saved as Record<string, unknown>;
  const savedId = typeof s['originId'] === 'string' && /^[a-z0-9-]{2,40}$/.test(s['originId']) ? s['originId'] : LONDON_ID;
  const known = t ? findOrigin(t, savedId) : null;
  // The origin to use: the saved one when the data still knows it, else the default (London).
  const base = t && known && savedId !== defaults.originId ? defaultRules(nowMs, t, savedId) : defaults;
  const sameOrigin = (base.originId ?? LONDON_ID) === savedId;
  const out: TripRules = { ...base, buffers: { ...base.buffers }, byOrigin: {} };
  const dep = typeof s['earliestDeparture'] === 'string' ? parseLocalDateTime(s['earliestDeparture'], base.originTz) : null;
  const back = typeof s['latestReturn'] === 'string' ? parseLocalDateTime(s['latestReturn'], base.originTz) : null;
  if (dep !== null && back !== null && back > dep && dep > nowMs) {
    out.earliestDeparture = s['earliestDeparture'] as string;
    out.latestReturn = s['latestReturn'] as string;
  }
  const md = num(s['maxDriveMin'], 1, 1440);
  if (md !== null && sameOrigin) out.maxDriveMin = md;
  if (s['maxDoorToSlopesMin'] === null) out.maxDoorToSlopesMin = null;
  else {
    const door = num(s['maxDoorToSlopesMin'], 60, 2880);
    if (door !== null) out.maxDoorToSlopesMin = door;
  }
  const ms = num(s['minSkiDays'], 1, 30);
  if (ms !== null && Number.isInteger(ms)) out.minSkiDays = ms;
  const wf = num(s['winterDriveFactor'], 1, 3);
  if (wf !== null) out.winterDriveFactor = wf;
  if (typeof s['liftOpen'] === 'string' && parseHm(s['liftOpen']) !== null) out.liftOpen = s['liftOpen'];
  if (typeof s['liftClose'] === 'string' && parseHm(s['liftClose']) !== null) out.liftClose = s['liftClose'];
  if (typeof s['includeWinterFlaggedRoutes'] === 'boolean') out.includeWinterFlaggedRoutes = s['includeWinterFlaggedRoutes'];
  if (typeof s['assumeConnections'] === 'boolean') out.assumeConnections = s['assumeConnections'];
  const ce = num(s['connectionExtraMin'], 0, 600);
  if (ce !== null) out.connectionExtraMin = ce;
  const ls = num(s['localStartMin'], 0, 1440);
  if (ls !== null && sameOrigin) out.localStartMin = ls;
  const b = s['buffers'];
  if (b && typeof b === 'object') {
    for (const k of Object.keys(DEFAULT_BUFFERS) as (keyof TripBuffers)[]) {
      if (k === 'homeToAirportMin' && !sameOrigin) continue;
      const n = num((b as Record<string, unknown>)[k], 0, 1440);
      if (n !== null) out.buffers[k] = n;
    }
  }
  // Per-origin numbers: the top-level ones are the saved origin's.
  const others: Record<string, OriginOverrides> = {};
  if (s['byOrigin'] && typeof s['byOrigin'] === 'object') {
    for (const [id, v] of Object.entries(s['byOrigin'] as Record<string, unknown>)) if (/^[a-z0-9-]{2,40}$/.test(id) && id !== savedId) others[id] = overridesOf(v);
  }
  const savedHome = b && typeof b === 'object' ? num((b as Record<string, unknown>)['homeToAirportMin'], 0, 1440) : null;
  const mine: OriginOverrides = { assumedFlightMin: record(s['assumedFlightMin'], 1, 3000), railMin: record(s['railMin'], 1, 3000), ...(savedHome !== null ? { homeToAirportMin: savedHome } : {}), ...(md !== null ? { maxDriveMin: md } : {}) };
  const activeId = base.originId ?? LONDON_ID;
  if (sameOrigin) {
    out.assumedFlightMin = mine.assumedFlightMin;
    out.railMin = mine.railMin;
    out.byOrigin = others;
  } else {
    // The saved origin is gone: keep its numbers aside, and use the ones saved for the origin we fell back to.
    const own = others[activeId];
    delete others[activeId];
    out.assumedFlightMin = own?.assumedFlightMin ?? {};
    out.railMin = own?.railMin ?? {};
    if (own?.homeToAirportMin !== undefined) out.buffers.homeToAirportMin = own.homeToAirportMin;
    if (own?.maxDriveMin !== undefined) out.maxDriveMin = own.maxDriveMin;
    out.byOrigin = { ...others, [savedId]: mine };
  }
  return out;
}

/** The part of the rules worth keeping. */
export function serializeRules(r: TripRules): string {
  const byOrigin: Record<string, OriginOverrides> = {};
  for (const [id, o] of Object.entries(r.byOrigin ?? {})) {
    if (Object.keys(o.assumedFlightMin).length > 0 || Object.keys(o.railMin).length > 0 || o.homeToAirportMin !== undefined || o.maxDriveMin !== undefined) byOrigin[id] = o;
  }
  return JSON.stringify({
    v: 2,
    originId: r.originId ?? LONDON_ID,
    earliestDeparture: r.earliestDeparture,
    latestReturn: r.latestReturn,
    maxDriveMin: r.maxDriveMin,
    maxDoorToSlopesMin: r.maxDoorToSlopesMin ?? null,
    winterDriveFactor: r.winterDriveFactor,
    liftOpen: r.liftOpen,
    liftClose: r.liftClose,
    includeWinterFlaggedRoutes: r.includeWinterFlaggedRoutes,
    assumeConnections: r.assumeConnections !== false,
    connectionExtraMin: r.connectionExtraMin ?? DEFAULT_CONNECTION_EXTRA_MIN,
    localStartMin: r.localStartMin ?? 0,
    minSkiDays: r.minSkiDays,
    buffers: r.buffers,
    assumedFlightMin: r.assumedFlightMin,
    railMin: r.railMin,
    byOrigin,
  });
}

/** Saved rules: version 2, else a version 1 save (London only, read as London's). */
export function loadRules(defaults: TripRules, nowMs: number, storage?: Pick<Storage, 'getItem'>, t?: Pick<TransfersFile, 'origins' | 'airports' | 'rail_hubs' | 'originsData'>): TripRules {
  try {
    const store = storage ?? localStorage;
    const raw = store.getItem(STORAGE_KEY) ?? store.getItem(STORAGE_KEY_V1);
    if (raw === null) return defaults;
    return sanitizeRules(JSON.parse(raw) as unknown, defaults, nowMs, t);
  } catch {
    return defaults;
  }
}

/** The departure city in the save, whatever the data knows about it; null when nothing is saved or readable. */
export function savedOriginId(storage?: Pick<Storage, 'getItem'>): string | null {
  try {
    const raw = (storage ?? localStorage).getItem(STORAGE_KEY);
    const id = raw === null ? null : (JSON.parse(raw) as Record<string, unknown> | null)?.['originId'];
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/** Returns false when storage refused (private window, quota). */
export function saveRules(rules: TripRules, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    (storage ?? localStorage).setItem(STORAGE_KEY, serializeRules(rules));
    return true;
  } catch {
    return false;
  }
}

/** Forgets the saved rules, both versions (otherwise a reset would read the old save again). */
export function clearRules(storage?: Pick<Storage, 'removeItem'>): boolean {
  try {
    const store = storage ?? localStorage;
    store.removeItem(STORAGE_KEY);
    store.removeItem(STORAGE_KEY_V1);
    return true;
  } catch {
    return false;
  }
}
