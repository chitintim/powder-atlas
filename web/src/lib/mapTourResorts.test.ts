/// <reference types="node" />
/**
 * "Show me round" over the committed zone images of every resort: each view must AIM at the ground its caption names.
 *
 * What this does not prove: that the camera SEES that ground. A ridge between the camera and the target could hide
 * it, and there is no line-of-sight check here because the repo ships no elevation to run one with: the zone images
 * carry only a height band and a facing, the slope images only an angle class, and the run files are flat lines.
 * Three band heights per resort are far too coarse to find a ridge. That is checked in the running map instead,
 * which reads the ground it drew at the middle of the screen and leaves the caption out when it differs
 * (`captionHolds`, tested in mapTour.test.ts and views/mapControlsView.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { ZoneIndex } from '../data/types';
import { TOUR_MIN_CLEAR, tourPatches } from './mapTour';
import { ASPECTS } from '../data/types';
import { zoneAt, zoneTerrain, type ZoneRasterData } from './zones';

const DIR = join(process.cwd(), 'public', 'terrain');
const INDEX = JSON.parse(readFileSync(join(DIR, 'zones', 'index.json'), 'utf8')) as ZoneIndex;

/** A plain 8-bit RGBA, non-interlaced PNG, which is what the pipeline writes. */
function decodePng(data: Buffer): { width: number; height: number; rgba: Uint8ClampedArray } {
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  expect([data[24], data[25], data[28]]).toEqual([8, 6, 0]);
  const chunks: Buffer[] = [];
  for (let at = 8; at < data.length; at += 12 + data.readUInt32BE(at)) {
    if (data.toString('latin1', at + 4, at + 8) === 'IDAT') chunks.push(data.subarray(at + 8, at + 8 + data.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const out = new Uint8ClampedArray(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] as number;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? (out[y * stride + x - 4] as number) : 0;
      const up = y > 0 ? (out[(y - 1) * stride + x] as number) : 0;
      const corner = x >= 4 && y > 0 ? (out[(y - 1) * stride + x - 4] as number) : 0;
      const p = left + up - corner;
      const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      const add = [0, left, up, (left + up) >> 1, paeth][filter] as number;
      out[y * stride + x] = ((raw[y * (stride + 1) + 1 + x] as number) + add) & 255;
    }
  }
  return { width, height, rgba: out };
}

const rasters = Object.entries(INDEX.resorts).map(([id, e]) => [id, { ...decodePng(readFileSync(join(DIR, e.png))), corners: e.corners } as ZoneRasterData] as const);

describe('show me round over every resort', () => {
  it('centres each view on the height and facing it captions, clockwise from north, on a patch big enough to see', () => {
    expect(rasters.length).toBeGreaterThanOrEqual(36);
    let stops = 0;
    let matched = 0;
    const counts: number[] = [];
    for (const [id, raster] of rasters) {
      const views = tourPatches(zoneTerrain(raster));
      counts.push(views.length);
      expect(views.length, id).toBeGreaterThanOrEqual(3);
      expect(views.map((v) => ASPECTS.indexOf(v.aspect)), id).toEqual(views.map((v) => ASPECTS.indexOf(v.aspect)).sort((a, b) => a - b));
      for (const v of views) {
        stops += 1;
        expect(v.clear, id).toBeGreaterThanOrEqual(TOUR_MIN_CLEAR);
        const hit = zoneAt(v.center[0], v.center[1], raster);
        if (hit?.band === v.band && hit.aspect === v.aspect) matched += 1;
      }
    }
    console.log(`show me round: ${rasters.length} resorts, ${stops} views, ${matched} centred on the captioned patch, ${Math.min(...counts)} to ${Math.max(...counts)} views a resort`);
    expect(matched).toBe(stops);
  }, 60000);
});
