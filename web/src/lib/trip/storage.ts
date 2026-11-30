/**
 * Default rules and saving them. The rules are kept in localStorage only; nothing is sent anywhere.
 * Reads and writes are wrapped: private windows and blocked storage must not break the page.
 */
import { DEFAULT_BUFFERS, DEFAULT_LIFT_CLOSE, DEFAULT_LIFT_OPEN, DEFAULT_MAX_DRIVE_MIN, DEFAULT_MIN_SKI_DAYS, DEFAULT_WINTER_DRIVE_FACTOR } from './assumptions';
import type { TransfersFile, TripBuffers, TripRules } from './types';
import { defaultWeekendWindow, parseHm, parseLocalDateTime } from './zones';

export const STORAGE_KEY = 'powder-atlas.trip-rules.v1';

export function defaultRules(nowMs: number, t: Pick<TransfersFile, 'origins' | 'airports'>): TripRules {
  const origins = t.origins.length > 0 ? t.origins : ['LHR'];
  const originTz = t.airports[origins[0] ?? '']?.timezone ?? 'Europe/London';
  return {
    originAirports: [...origins],
    originTz,
    originLabel: originTz === 'Europe/London' ? 'London' : (originTz.split('/').pop() ?? 'home').replace(/_/g, ' '),
    ...defaultWeekendWindow(nowMs, originTz),
    buffers: { ...DEFAULT_BUFFERS },
    maxDriveMin: DEFAULT_MAX_DRIVE_MIN,
    winterDriveFactor: DEFAULT_WINTER_DRIVE_FACTOR,
    liftOpen: DEFAULT_LIFT_OPEN,
    liftClose: DEFAULT_LIFT_CLOSE,
    assumedFlightMin: {},
    railMin: {},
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

/**
 * Merges saved values over the defaults, dropping anything malformed. Dates that are already past are replaced by the
 * coming weekend, because a trip in the past has no forecast.
 */
export function sanitizeRules(saved: unknown, defaults: TripRules, nowMs: number): TripRules {
  if (!saved || typeof saved !== 'object') return defaults;
  const s = saved as Record<string, unknown>;
  const out: TripRules = { ...defaults, buffers: { ...defaults.buffers } };
  const dep = typeof s['earliestDeparture'] === 'string' ? parseLocalDateTime(s['earliestDeparture'], defaults.originTz) : null;
  const back = typeof s['latestReturn'] === 'string' ? parseLocalDateTime(s['latestReturn'], defaults.originTz) : null;
  if (dep !== null && back !== null && back > dep && dep > nowMs) {
    out.earliestDeparture = s['earliestDeparture'] as string;
    out.latestReturn = s['latestReturn'] as string;
  }
  const md = num(s['maxDriveMin'], 1, 1440);
  if (md !== null) out.maxDriveMin = md;
  const ms = num(s['minSkiDays'], 1, 30);
  if (ms !== null && Number.isInteger(ms)) out.minSkiDays = ms;
  const wf = num(s['winterDriveFactor'], 1, 3);
  if (wf !== null) out.winterDriveFactor = wf;
  if (typeof s['liftOpen'] === 'string' && parseHm(s['liftOpen']) !== null) out.liftOpen = s['liftOpen'];
  if (typeof s['liftClose'] === 'string' && parseHm(s['liftClose']) !== null) out.liftClose = s['liftClose'];
  if (typeof s['includeWinterFlaggedRoutes'] === 'boolean') out.includeWinterFlaggedRoutes = s['includeWinterFlaggedRoutes'];
  const b = s['buffers'];
  if (b && typeof b === 'object') {
    for (const k of Object.keys(DEFAULT_BUFFERS) as (keyof TripBuffers)[]) {
      const n = num((b as Record<string, unknown>)[k], 0, 1440);
      if (n !== null) out.buffers[k] = n;
    }
  }
  out.assumedFlightMin = record(s['assumedFlightMin'], 1, 3000);
  out.railMin = record(s['railMin'], 1, 3000);
  return out;
}

/** The part of the rules worth keeping. */
export function serializeRules(r: TripRules): string {
  return JSON.stringify({
    earliestDeparture: r.earliestDeparture,
    latestReturn: r.latestReturn,
    maxDriveMin: r.maxDriveMin,
    winterDriveFactor: r.winterDriveFactor,
    liftOpen: r.liftOpen,
    liftClose: r.liftClose,
    includeWinterFlaggedRoutes: r.includeWinterFlaggedRoutes,
    minSkiDays: r.minSkiDays,
    buffers: r.buffers,
    assumedFlightMin: r.assumedFlightMin,
    railMin: r.railMin,
  });
}

export function loadRules(defaults: TripRules, nowMs: number, storage?: Pick<Storage, 'getItem'>): TripRules {
  try {
    const store = storage ?? localStorage;
    const raw = store.getItem(STORAGE_KEY);
    if (raw === null) return defaults;
    return sanitizeRules(JSON.parse(raw) as unknown, defaults, nowMs);
  } catch {
    return defaults;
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

export function clearRules(storage?: Pick<Storage, 'removeItem'>): boolean {
  try {
    (storage ?? localStorage).removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
