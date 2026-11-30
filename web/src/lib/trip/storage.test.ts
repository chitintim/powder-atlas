import { describe, expect, it } from 'vitest';
import { clearRules, defaultRules, loadRules, sanitizeRules, saveRules, STORAGE_KEY } from './storage';
import { FIXTURE } from './testFixtures';

const NOW = Date.parse('2026-11-30T12:00:00Z');

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

describe('trip rule storage', () => {
  const defaults = defaultRules(NOW, FIXTURE);
  it('defaults: London, the coming weekend, no winter-flagged routes', () => {
    expect(defaults.originAirports).toEqual(['LHR']);
    expect(defaults.originTz).toBe('Europe/London');
    expect(defaults.earliestDeparture).toBe('2026-12-04T18:00');
    expect(defaults.latestReturn).toBe('2026-12-07T08:00');
    expect(defaults.includeWinterFlaggedRoutes).toBe(false);
  });
  it('round-trips through storage', () => {
    const s = fakeStorage();
    const edited = { ...defaults, maxDriveMin: 150, latestReturn: '2026-12-06T22:00', assumedFlightMin: { GVA: 95 }, railMin: { 'rail:nagano': 120 } };
    expect(saveRules(edited, s)).toBe(true);
    const back = loadRules(defaults, NOW, s);
    expect(back.maxDriveMin).toBe(150);
    expect(back.latestReturn).toBe('2026-12-06T22:00');
    expect(back.assumedFlightMin).toEqual({ GVA: 95 });
    expect(back.railMin).toEqual({ 'rail:nagano': 120 });
    clearRules(s);
    expect(loadRules(defaults, NOW, s)).toEqual(defaults);
  });
  it('dates in the past fall back to the coming weekend', () => {
    const back = sanitizeRules({ earliestDeparture: '2026-11-20T18:00', latestReturn: '2026-11-23T08:00', maxDriveMin: 90 }, defaults, NOW);
    expect(back.earliestDeparture).toBe(defaults.earliestDeparture);
    expect(back.maxDriveMin).toBe(90);
  });
  it('ignores malformed values and survives broken or blocked storage', () => {
    const back = sanitizeRules({ maxDriveMin: 'lots', buffers: { sleepMin: -5, leaveSlopeMin: 30 }, liftOpen: '9am', assumedFlightMin: { GVA: -1, LYS: 90, 'x y': 5 } }, defaults, NOW);
    expect(back.maxDriveMin).toBe(defaults.maxDriveMin);
    expect(back.buffers.sleepMin).toBe(defaults.buffers.sleepMin);
    expect(back.buffers.leaveSlopeMin).toBe(30);
    expect(back.liftOpen).toBe('09:00');
    expect(back.assumedFlightMin).toEqual({ LYS: 90 });
    const bad = fakeStorage();
    bad.setItem(STORAGE_KEY, '{not json');
    expect(loadRules(defaults, NOW, bad)).toEqual(defaults);
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(loadRules(defaults, NOW, throwing)).toEqual(defaults);
    expect(saveRules(defaults, throwing)).toBe(false);
  });
});
