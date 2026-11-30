import { describe, expect, it } from 'vitest';
import { DEM, DEM_FALLBACK } from '../config/sources';
import { createDemFailover } from './demFailover';

describe('DEM source settings', () => {
  it('Mapterhorn is terrarium, 512 px, capped at z15 (checked with curl); the fallback is AWS terrarium', () => {
    expect(DEM.encoding).toBe('terrarium');
    expect(DEM.tileSize).toBe(512);
    expect(DEM.maxzoom).toBe(15);
    expect(DEM.tiles[0]).toContain('tiles.mapterhorn.com');
    expect(DEM_FALLBACK.encoding).toBe('terrarium');
    expect(DEM_FALLBACK.tiles[0]).toContain('elevation-tiles-prod/terrarium');
    expect(DEM_FALLBACK.maxzoom).toBeLessThanOrEqual(15);
  });
});

describe('createDemFailover', () => {
  it('starts on the main source and switches once, on a DEM error', () => {
    const f = createDemFailover();
    expect(f.current).toBe(DEM);
    expect(f.onError('openmaptiles')).toBeNull();
    expect(f.onError(undefined)).toBeNull();
    expect(f.current).toBe(DEM);
    expect(f.onError('dem')).toBeNull();
    expect(f.onError('dem')).toBeNull();
    expect(f.onError('dem')).toBe(DEM_FALLBACK);
    expect(f.current).toBe(DEM_FALLBACK);
    expect(f.onError('dem')).toBeNull();
  });
});
