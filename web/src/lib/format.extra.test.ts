import { describe, expect, it } from 'vitest';
import { compass16, dayParts, densityWord, fmtNum } from './format';
import { boundsOf, presentRegions } from './regions';

describe('format helpers', () => {
  it('densityWord boundaries', () => {
    expect(densityWord(69)).toBe('very light');
    expect(densityWord(70)).toBe('light');
    expect(densityWord(99)).toBe('light');
    expect(densityWord(100)).toBe('medium');
    expect(densityWord(149)).toBe('medium');
    expect(densityWord(150)).toBe('heavy');
    expect(densityWord(null)).toBe('unknown');
  });
  it('compass16', () => {
    expect(compass16(0)).toBe('N');
    expect(compass16(300)).toBe('WNW');
    expect(compass16(-90)).toBe('W');
    expect(compass16(359)).toBe('N');
  });
  it('fmtNum prints a true minus and dashes for missing', () => {
    expect(fmtNum(-9.8, 1)).toBe('−9.8');
    expect(fmtNum(null)).toBe('–');
    expect(fmtNum(Number.NaN)).toBe('–');
  });
  it('dayParts is time-zone independent', () => {
    expect(dayParts('2026-11-30')).toMatchObject({ weekday: 'Mon', day: '30', month: 'Nov', long: 'Mon 30 Nov' });
  });
});

describe('regions', () => {
  it('boundsOf pads and never collapses a single point', () => {
    expect(boundsOf([])).toBeNull();
    const [w, s, e, n] = boundsOf([{ lon: 10, lat: 45 }]) as number[];
    expect(e as number).toBeGreaterThan(w as number);
    expect(n as number).toBeGreaterThan(s as number);
    const b = boundsOf([{ lon: 0, lat: 0 }, { lon: 10, lat: 10 }], 0) as number[];
    expect(b).toEqual([0, 0, 10, 10]);
  });
  it('presentRegions keeps the display order and drops absent regions', () => {
    expect(presentRegions(['french-alps', 'hokkaido', 'french-alps', 'zz'])).toEqual(['hokkaido', 'french-alps', 'zz']);
  });
});
