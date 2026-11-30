import { describe, expect, it } from 'vitest';
import { ROSE_CENTRE, ROSE_HOLE, ROSE_RING_WIDTH, cellCentre, cellPath, polar, ringRadii, roseNeighbour, sectorCentreBearing } from './rose';

describe('rose geometry', () => {
  it('bearings: N is 0, clockwise by 45', () => {
    expect(sectorCentreBearing('N')).toBe(0);
    expect(sectorCentreBearing('E')).toBe(90);
    expect(sectorCentreBearing('S')).toBe(180);
    expect(sectorCentreBearing('NW')).toBe(315);
    expect(sectorCentreBearing(8)).toBe(0);
  });
  it('polar: north is up, east is right', () => {
    const n = polar(100, 100, 50, 0);
    expect(n.x).toBeCloseTo(100);
    expect(n.y).toBeCloseTo(50);
    const e = polar(100, 100, 50, 90);
    expect(e.x).toBeCloseTo(150);
    expect(e.y).toBeCloseTo(100);
    const s = polar(100, 100, 50, 180);
    expect(s.y).toBeCloseTo(150);
  });
  it('sector N is centred on the top', () => {
    const c = cellCentre('top', 'N');
    expect(c.x).toBeCloseTo(ROSE_CENTRE);
    expect(c.y).toBeLessThan(ROSE_CENTRE);
    const se = cellCentre('mid', 'SE');
    expect(se.x).toBeGreaterThan(ROSE_CENTRE);
    expect(se.y).toBeGreaterThan(ROSE_CENTRE);
    const w = cellCentre('base', 'W');
    expect(w.x).toBeLessThan(ROSE_CENTRE);
    expect(w.y).toBeCloseTo(ROSE_CENTRE);
  });
  it('base is the inner ring and top the outer', () => {
    expect(ringRadii('base')).toEqual({ inner: ROSE_HOLE, outer: ROSE_HOLE + ROSE_RING_WIDTH });
    expect(ringRadii('top').outer).toBeGreaterThan(ringRadii('mid').outer);
    expect(ringRadii('mid').inner).toBe(ringRadii('base').outer);
  });
  it('cell path is a closed annular sector with two arcs', () => {
    const d = cellPath('top', 'N');
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/A/g)).toHaveLength(2);
    // The N sector's outer start is left of centre, its end is right of centre.
    const nums = d.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    expect(nums[0]).toBeLessThan(ROSE_CENTRE);
    expect(nums[7]).toBeGreaterThan(ROSE_CENTRE);
  });
  it('all points of a cell lie within its ring radii', () => {
    const { inner, outer } = ringRadii('mid');
    const d = cellPath('mid', 'SW');
    const pts = [...d.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[2]), y: Number(m[3]) }));
    expect(pts.length).toBeGreaterThanOrEqual(2);
    for (const p of pts) {
      const r = Math.hypot(p.x - ROSE_CENTRE, p.y - ROSE_CENTRE);
      expect(r).toBeGreaterThanOrEqual(inner - 0.1);
      expect(r).toBeLessThanOrEqual(outer + 0.1);
    }
  });
});

describe('rose keyboard moves', () => {
  it('left/right go round the ring and wrap', () => {
    expect(roseNeighbour('ArrowRight', { band: 'mid', aspect: 'N' })).toEqual({ band: 'mid', aspect: 'NE' });
    expect(roseNeighbour('ArrowLeft', { band: 'mid', aspect: 'N' })).toEqual({ band: 'mid', aspect: 'NW' });
    expect(roseNeighbour('ArrowRight', { band: 'top', aspect: 'NW' })).toEqual({ band: 'top', aspect: 'N' });
  });
  it('up is outward, down is inward, both clamp', () => {
    expect(roseNeighbour('ArrowUp', { band: 'base', aspect: 'S' })).toEqual({ band: 'mid', aspect: 'S' });
    expect(roseNeighbour('ArrowUp', { band: 'top', aspect: 'S' })).toEqual({ band: 'top', aspect: 'S' });
    expect(roseNeighbour('ArrowDown', { band: 'top', aspect: 'S' })).toEqual({ band: 'mid', aspect: 'S' });
    expect(roseNeighbour('ArrowDown', { band: 'base', aspect: 'S' })).toEqual({ band: 'base', aspect: 'S' });
  });
  it('Home and End jump to the first and last sector of the ring; other keys are ignored', () => {
    expect(roseNeighbour('Home', { band: 'mid', aspect: 'E' })).toEqual({ band: 'mid', aspect: 'N' });
    expect(roseNeighbour('End', { band: 'mid', aspect: 'E' })).toEqual({ band: 'mid', aspect: 'NW' });
    expect(roseNeighbour('a', { band: 'mid', aspect: 'E' })).toBeNull();
  });
});
