import { describe, expect, it } from 'vitest';
import { anchorWords, chartGeometry, niceTicks } from './modelChart';

describe('niceTicks', () => {
  it('gives three to five round ticks inside the range', () => {
    for (const [lo, hi] of [[0, 50], [0, 1], [-25, 5], [40, 400], [0, 7], [33.3, 250]] as const) {
      const t = niceTicks(lo, hi);
      expect(t.length).toBeGreaterThanOrEqual(3);
      expect(t.length).toBeLessThanOrEqual(5);
      expect(Math.min(...t)).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(Math.max(...t)).toBeLessThanOrEqual(hi + 1e-9);
    }
  });
});

describe('chartGeometry', () => {
  const pts: [number, number][] = [[0, 0], [15, 0.6], [50, 1]];
  const g = chartGeometry([{ label: 'a', points: pts }], [[15, 0.6]], [0, 1]);
  it('maps points inside the plot area', () => {
    for (const [x, y] of pts) {
      expect(g.x(x)).toBeGreaterThanOrEqual(g.plot.left);
      expect(g.x(x)).toBeLessThanOrEqual(g.plot.right);
      expect(g.y(y)).toBeGreaterThanOrEqual(g.plot.top);
      expect(g.y(y)).toBeLessThanOrEqual(g.plot.bottom);
    }
    expect(g.y(1)).toBeLessThan(g.y(0));
    expect(g.dots).toHaveLength(1);
    expect(g.paths[0]).toMatch(/^M/);
  });
  it('has a 0 to 1 y axis and x ticks inside the plot', () => {
    expect(g.yTicks.map((t) => t.value)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(g.xTicks.length).toBeGreaterThanOrEqual(3);
    for (const t of g.xTicks) expect(t.pos).toBeGreaterThanOrEqual(g.plot.left - 1e-6);
  });
  it('copes with a single flat series and no fixed y axis', () => {
    const f = chartGeometry([{ label: 'a', points: [[0, 5], [10, 5]] }], [], null);
    expect(f.yDomain[1]).toBeGreaterThan(f.yDomain[0]);
    expect(Number.isFinite(f.y(5))).toBe(true);
  });
});

describe('anchorWords', () => {
  it('states anchors in words', () => {
    expect(anchorWords([[15, 0.6], [30, 0.9]], 'cm')).toBe('0.6 at 15 cm, 0.9 at 30 cm');
  });
});
