import { describe, expect, it } from 'vitest';
import { dayBoundaries, extent, linePath, linearScale, niceRange, nowIndex, ticks } from './timeline';

describe('timeline helpers', () => {
  it('linearScale maps and inverts ranges', () => {
    const y = linearScale(0, 10, 100, 0);
    expect(y(0)).toBe(100);
    expect(y(10)).toBe(0);
    expect(y(5)).toBe(50);
  });
  it('niceRange rounds outwards and never collapses', () => {
    expect(niceRange(-13.2, -9.1, 5)).toEqual([-15, -5]);
    expect(niceRange(0, 0, 5)).toEqual([0, 5]);
    expect(ticks(-10, 10, 5)).toEqual([-10, -5, 0, 5, 10]);
  });
  it('linePath breaks at missing values', () => {
    const d = linePath([1, 2, null, 3], (i) => i * 10, (v) => v * 10);
    expect(d).toBe('M0 10L10 20M30 30');
    expect(linePath([null, null], (i) => i, (v) => v)).toBe('');
  });
  it('dayBoundaries finds the first hour of each local date', () => {
    const t = ['2026-11-27T22:00+09:00', '2026-11-27T23:00+09:00', '2026-11-28T00:00+09:00', '2026-11-28T01:00+09:00'];
    expect(dayBoundaries(t)).toEqual([{ index: 0, date: '2026-11-27' }, { index: 2, date: '2026-11-28' }]);
  });
  it('nowIndex interpolates within the series and is null outside it', () => {
    const t = ['2026-11-30T00:00+09:00', '2026-11-30T01:00+09:00', '2026-11-30T02:00+09:00'];
    const at = (iso: string) => Date.parse(iso);
    expect(nowIndex(t, at('2026-11-30T01:30+09:00'))).toBeCloseTo(1.5);
    expect(nowIndex(t, at('2026-11-30T00:00+09:00'))).toBe(0);
    expect(nowIndex(t, at('2026-11-29T20:00+09:00'))).toBeNull();
    expect(nowIndex(t, at('2026-12-02T00:00+09:00'))).toBeNull();
    expect(nowIndex([], 0)).toBeNull();
  });
  it('extent ignores nulls', () => {
    expect(extent([null, 3, -2, 8])).toEqual([-2, 8]);
    expect(extent([null])).toBeNull();
  });
});
