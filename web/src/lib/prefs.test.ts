import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFS_KEY, getPrefs, isFavourite, reloadPrefs, setPrefs, subscribe, toggleFavourite } from './prefs';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('prefs', () => {
  it('starts with metric units, no favourites and nothing dismissed', () => {
    expect(getPrefs()).toEqual({ units: { snow: 'cm', temp: 'c', wind: 'kmh', length: 'm' }, favourites: [], lastRegion: null, installDismissed: false });
  });
  it('merges a partial change, stores it under one versioned key and reads it back', () => {
    setPrefs({ units: { temp: 'f' }, lastRegion: 'hokkaido' });
    expect(getPrefs().units).toEqual({ snow: 'cm', temp: 'f', wind: 'kmh', length: 'm' });
    expect(PREFS_KEY).toBe('powder-atlas.prefs.v1');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string).lastRegion).toBe('hokkaido');
    reloadPrefs();
    expect(getPrefs().units.temp).toBe('f');
    expect(getPrefs().lastRegion).toBe('hokkaido');
  });
  it('tells subscribers once per real change and stops after unsubscribe', () => {
    const fn = vi.fn();
    const off = subscribe(fn);
    setPrefs({ units: { snow: 'in' } });
    setPrefs({ units: { snow: 'in' } });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0]?.[0].units.snow).toBe('in');
    off();
    setPrefs({ units: { snow: 'cm' } });
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('toggles favourites, keeps order, ignores duplicates and odd ids', () => {
    expect(toggleFavourite('kiroro')).toBe(true);
    expect(toggleFavourite('niseko-united')).toBe(true);
    expect(isFavourite('kiroro')).toBe(true);
    expect(getPrefs().favourites).toEqual(['kiroro', 'niseko-united']);
    expect(toggleFavourite('kiroro')).toBe(false);
    expect(getPrefs().favourites).toEqual(['niseko-united']);
    expect(toggleFavourite('../x')).toBe(false);
    setPrefs({ favourites: ['a', 'a', 'B!', 'b'] });
    expect(getPrefs().favourites).toEqual(['a', 'b']);
  });
  it('survives corrupt or hostile stored values', () => {
    localStorage.setItem(PREFS_KEY, '{"units":{"snow":"furlongs","temp":"f"},"favourites":"x","lastRegion":5,"installDismissed":"yes"}');
    reloadPrefs();
    expect(getPrefs()).toEqual({ units: { snow: 'cm', temp: 'f', wind: 'kmh', length: 'm' }, favourites: [], lastRegion: null, installDismissed: false });
    localStorage.setItem(PREFS_KEY, 'not json');
    reloadPrefs();
    expect(getPrefs().units.snow).toBe('cm');
  });
  it('keeps working in memory when storage throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    setPrefs({ installDismissed: true });
    expect(getPrefs().installDismissed).toBe(true);
    spy.mockRestore();
  });
  it('returns a frozen copy', () => {
    const p = getPrefs();
    expect(Object.isFrozen(p)).toBe(true);
    expect(() => {
      (p.favourites as string[]).push('x');
    }).toThrow();
  });
});
