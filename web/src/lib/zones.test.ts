import { describe, expect, it } from 'vitest';
import type { Cell, ImageCorners } from '../data/types';
import { validateZoneIndex } from '../data/validate';
import { readScore } from './classes';
import { SCORE_STEPS, scoreStep } from './scoreScale';
import { UNKNOWN_COLOR } from './terrainRuns';
import { buildZoneLut, decodeZoneCode, pixelAt, recolourZones, zoneAt, zoneCode, zoneCodeAt, zoneReadout } from './zones';

const cell = (band: Cell['band'], aspect: Cell['aspect'], score: number, cls: Cell['class'] = 'settled_powder'): Cell => ({
  band,
  aspect,
  score,
  class: cls,
  powder_depth_cm: 10,
  surface_density_kg_m3: 80,
  components: { depth: 1, density: 1, wind: 1, surface: 1, layering: 1, underneath: 1 },
  flags: [],
  why: [],
});

const rgbOf = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

describe('zone codes', () => {
  it('encodes band and aspect as 1 + band*8 + aspect, and decodes the same', () => {
    expect(zoneCode('base', 'N')).toBe(1);
    expect(zoneCode('base', 'NW')).toBe(8);
    expect(zoneCode('mid', 'N')).toBe(9);
    expect(zoneCode('top', 'NW')).toBe(24);
    expect(decodeZoneCode(1)).toEqual({ band: 'base', aspect: 'N' });
    expect(decodeZoneCode(14)).toEqual({ band: 'mid', aspect: 'SW' });
    expect(decodeZoneCode(24)).toEqual({ band: 'top', aspect: 'NW' });
    for (let c = 1; c <= 24; c++) {
      const z = decodeZoneCode(c)!;
      expect(zoneCode(z.band, z.aspect)).toBe(c);
    }
  });
  it('rejects codes outside 1 to 24', () => {
    for (const c of [0, 25, -1, 255, 1.5, NaN]) expect(decodeZoneCode(c)).toBeNull();
  });
});

describe('colour table', () => {
  it('has 25 RGBA entries; entry 0 is transparent; each cell takes its score step colour', () => {
    const lut = buildZoneLut([cell('top', 'NE', 85), cell('base', 'N', 5)]);
    expect(lut).toHaveLength(25 * 4);
    expect([...lut.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    const topNE = zoneCode('top', 'NE') * 4;
    expect([...lut.slice(topNE, topNE + 4)]).toEqual([...rgbOf(SCORE_STEPS[4]!.fill), 255]);
    const baseN = 1 * 4;
    expect([...lut.slice(baseN, baseN + 4)]).toEqual([...rgbOf(SCORE_STEPS[0]!.fill), 255]);
  });
  it('gives a code with no cell the neutral grey', () => {
    const lut = buildZoneLut([cell('top', 'NE', 85)]);
    const k = zoneCode('mid', 'S') * 4;
    expect([...lut.slice(k, k + 4)]).toEqual([...rgbOf(UNKNOWN_COLOR), 255]);
  });
  it('uses only the blue score scale: no red, orange or black among the five colours', () => {
    for (const s of SCORE_STEPS) {
      const [r, , b] = rgbOf(s.fill) as [number, number, number];
      expect(b).toBeGreaterThanOrEqual(r);
    }
  });
});

describe('recolourZones', () => {
  const px = (r: number, g: number, b: number, a: number) => [r, g, b, a];
  const img = new Uint8ClampedArray([
    ...px(zoneCode('top', 'N'), 0, 0, 255), // classified
    ...px(0, 0, 0, 0), // unclassified
    ...px(25, 0, 0, 255), // code above range
    ...px(0, 0, 0, 255), // code 0 but opaque
    ...px(zoneCode('mid', 'E'), 0, 0, 128), // partly transparent
    ...px(zoneCode('mid', 'E'), 7, 0, 255), // green channel set: not a zone pixel
    ...px(zoneCode('base', 'SW'), 0, 0, 255),
  ]);
  const lut = buildZoneLut([cell('top', 'N', 70), cell('base', 'SW', 10)]);

  it('colours classified pixels and makes everything else transparent, in one pass over the same-length array', () => {
    const out = recolourZones(img, lut);
    expect(out).toHaveLength(img.length);
    expect([...out.slice(0, 4)]).toEqual([...rgbOf(SCORE_STEPS[3]!.fill), 255]);
    for (const i of [1, 2, 3, 4, 5]) expect([...out.slice(i * 4, i * 4 + 4)]).toEqual([0, 0, 0, 0]);
    expect([...out.slice(24, 28)]).toEqual([...rgbOf(SCORE_STEPS[0]!.fill), 255]);
  });
  it('reuses a buffer when given one, and overwrites every pixel of it', () => {
    const buf = new Uint8ClampedArray(img.length).fill(9);
    const out = recolourZones(img, lut, buf);
    expect(out).toBe(buf);
    expect(out[4]).toBe(0);
    expect(out[7]).toBe(0);
  });
  it('recolours 768 x 768 pixels', () => {
    const big = new Uint8ClampedArray(768 * 768 * 4);
    for (let i = 0; i < big.length; i += 4) {
      big[i] = 1 + ((i >> 2) % 24);
      big[i + 3] = 255;
    }
    const out = recolourZones(big, lut);
    expect(out[3]).toBe(255);
    expect(out).toHaveLength(big.length);
  });
});

describe('pixel lookup', () => {
  // 4 x 2 image covering lon 10..14, lat 40..41 (axis-aligned corners, near the equator so Mercator is almost linear).
  const corners: ImageCorners = [
    [10, 41],
    [14, 41],
    [14, 40],
    [10, 40],
  ];
  it('maps a point inside an axis-aligned image to its pixel', () => {
    expect(pixelAt(10.1, 40.99, corners, 4, 2)).toEqual({ x: 0, y: 0 });
    expect(pixelAt(13.9, 40.01, corners, 4, 2)).toEqual({ x: 3, y: 1 });
    expect(pixelAt(12.5, 40.9, corners, 4, 2)).toEqual({ x: 2, y: 0 });
  });
  it('is linear in Web Mercator, as the image source is: the middle row boundary is not at the middle latitude', () => {
    const tall: ImageCorners = [
      [0, 60],
      [1, 60],
      [1, 40],
      [0, 40],
    ];
    const midLat = 50;
    // At the geometric middle latitude, the point lies in the lower half (Mercator stretches the north).
    expect(pixelAt(0.5, midLat, tall, 1, 100)?.y).toBeGreaterThan(50);
  });
  it('returns null outside the image', () => {
    expect(pixelAt(9.9, 40.5, corners, 4, 2)).toBeNull();
    expect(pixelAt(14.1, 40.5, corners, 4, 2)).toBeNull();
    expect(pixelAt(12, 41.1, corners, 4, 2)).toBeNull();
    expect(pixelAt(12, 39.9, corners, 4, 2)).toBeNull();
    expect(pixelAt(NaN, 40.5, corners, 4, 2)).toBeNull();
  });
  it('reads the class at a point; unclassified, partly transparent and out-of-image give null', () => {
    const rgba = new Uint8ClampedArray(4 * 2 * 4);
    const set = (x: number, y: number, r: number, a = 255) => rgba.set([r, 0, 0, a], (y * 4 + x) * 4);
    set(0, 0, zoneCode('top', 'N'));
    set(3, 1, zoneCode('base', 'W'));
    set(1, 0, zoneCode('mid', 'E'), 100);
    const raster = { rgba, width: 4, height: 2, corners };
    expect(zoneAt(10.2, 40.9, raster)).toEqual({ band: 'top', aspect: 'N' });
    expect(zoneAt(13.9, 40.1, raster)).toEqual({ band: 'base', aspect: 'W' });
    expect(zoneAt(11.5, 40.9, raster)).toBeNull(); // partly transparent
    expect(zoneAt(12.5, 40.1, raster)).toBeNull(); // unclassified
    expect(zoneAt(20, 40.1, raster)).toBeNull(); // outside
    expect(zoneCodeAt(rgba, 4, 2, 9, 9)).toBe(0);
  });
});

describe('readout text', () => {
  it('reads like "Upper mountain, north-east-facing — score 62, settled powder"', () => {
    expect(zoneReadout({ band: 'top', aspect: 'NE' }, cell('top', 'NE', 62))).toBe('Upper mountain, north-east-facing — score 62, settled powder, very good');
  });
  it('a poor score keeps the scale word the rose uses, so a 10 is never just "settled powder"', () => {
    const text = zoneReadout({ band: 'top', aspect: 'NE' }, cell('top', 'NE', 10));
    expect(text).toBe('Upper mountain, north-east-facing — score 10, settled powder, poor');
    expect(text).toContain(readScore('settled_powder', scoreStep(10).label, 10).text.toLowerCase());
  });
  it('says so when the day has no cell', () => {
    expect(zoneReadout({ band: 'base', aspect: 'S' }, null)).toBe('Lower mountain, south-facing — no score for this day');
  });
});

describe('zone index validation', () => {
  const entry = { png: 'zones/kiroro.png', width: 768, height: 640, corners: [[1, 2], [3, 2], [3, 0], [1, 0]], band_thresholds_m: { base_mid: 686.5, mid_top: 1015.5 }, ground_resolution_m: 14 };
  it('accepts the documented shape, with or without a resorts wrapper', () => {
    expect(validateZoneIndex({ resorts: { kiroro: entry } }).resorts.kiroro?.width).toBe(768);
    expect(validateZoneIndex({ kiroro: entry }).resorts.kiroro?.png).toBe('zones/kiroro.png');
  });
  it('drops a bad entry and keeps the good one', () => {
    const idx = validateZoneIndex({ resorts: { kiroro: entry, broken: { ...entry, width: 0 }, odd: { ...entry, png: '../x.png' } } });
    expect(Object.keys(idx.resorts)).toEqual(['kiroro']);
  });
});
