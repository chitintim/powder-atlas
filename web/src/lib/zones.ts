/**
 * The powder-map layer, as pure functions: decode the class code of a zone pixel, build the
 * 24-entry colour table for a day, recolour a whole image in one typed-array pass, and turn a
 * longitude and latitude into the pixel (and so the band and aspect) under the pointer.
 *
 * No DOM and no MapLibre here, so every function is tested directly. The canvas and PNG work
 * is in map/zoneRaster.ts.
 *
 * Zone PNG format (docs/design/00_contract_v0.md, "Zone raster"): R = 1 + band_index * 8 +
 * aspect_index, G = B = 0, A = 255. Band 0 base, 1 mid, 2 top. Aspect 0..7 = N, NE, E, SE,
 * S, SW, W, NW. A pixel that is not classified is fully transparent.
 */
import { ASPECTS, BAND_KEYS, type Aspect, type BandKey, type Cell, type ImageCorners } from '../data/types';
import { depthStep, mapNoValue, mapRamp, rampColour } from './mapRamp';

export const ZONE_CODE_COUNT = BAND_KEYS.length * ASPECTS.length;

/** Class code (1 to 24) for a band and aspect. */
export function zoneCode(band: BandKey, aspect: Aspect): number {
  return 1 + BAND_KEYS.indexOf(band) * ASPECTS.length + ASPECTS.indexOf(aspect);
}

/** Band and aspect for a class code, or null when the code is outside 1 to 24. */
export function decodeZoneCode(code: number): { band: BandKey; aspect: Aspect } | null {
  if (!Number.isInteger(code) || code < 1 || code > ZONE_CODE_COUNT) return null;
  const i = code - 1;
  return { band: BAND_KEYS[Math.floor(i / ASPECTS.length)] as BandKey, aspect: ASPECTS[i % ASPECTS.length] as Aspect };
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** What the patches show: the score, or the modelled powder depth. */
export type ZoneView = 'score' | 'depth';

/**
 * Colour table for one day: 25 RGBA entries (index = class code; entry 0 is transparent).
 * A code whose cell (or whose depth) is missing gets the neutral grey. Colours are the five map steps only.
 */
export function buildZoneLut(cells: readonly Cell[], view: ZoneView = 'score', dark = false): Uint8ClampedArray {
  const lut = new Uint8ClampedArray((ZONE_CODE_COUNT + 1) * 4);
  const byKey = new Map(cells.map((c) => [`${c.band}/${c.aspect}`, c]));
  for (let code = 1; code <= ZONE_CODE_COUNT; code++) {
    const z = decodeZoneCode(code) as { band: BandKey; aspect: Aspect };
    const cell = byKey.get(`${z.band}/${z.aspect}`);
    let colour = mapNoValue(dark);
    // A patch the model could not judge is grey, never a step of the scale.
    if (cell && cell.class !== 'unknown') {
      const step = view === 'depth' ? depthStep(cell.powder_depth_cm) : -1;
      if (view === 'score') colour = rampColour(cell.score, dark);
      else if (step >= 0) colour = mapRamp(dark)[step] as string;
    }
    const [r, g, b] = hexToRgb(colour);
    lut.set([r, g, b, 255], code * 4);
  }
  return lut;
}

/**
 * Recolour a zone image: one pass over the RGBA bytes. A pixel keeps a colour only when it is
 * fully opaque with G = B = 0 and a class code in 1 to 24; every other pixel (unclassified,
 * partly transparent, other codes) becomes fully transparent. `out` can be passed to reuse a
 * buffer of the same length.
 */
export function recolourZones(rgba: Uint8ClampedArray, lut: Uint8ClampedArray, out: Uint8ClampedArray = new Uint8ClampedArray(rgba.length)): Uint8ClampedArray {
  for (let i = 0; i < rgba.length; i += 4) {
    const code = rgba[i] as number;
    if (code >= 1 && code <= ZONE_CODE_COUNT && rgba[i + 3] === 255 && rgba[i + 1] === 0 && rgba[i + 2] === 0) {
      const k = code * 4;
      out[i] = lut[k] as number;
      out[i + 1] = lut[k + 1] as number;
      out[i + 2] = lut[k + 2] as number;
      out[i + 3] = lut[k + 3] as number;
    } else {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    }
  }
  return out;
}

/** Class code stored at a pixel, or 0 when the pixel is unclassified, partly transparent or outside the image. */
export function zoneCodeAt(rgba: Uint8ClampedArray, width: number, height: number, x: number, y: number): number {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) return 0;
  const i = (y * width + x) * 4;
  const code = rgba[i] as number;
  return code >= 1 && code <= ZONE_CODE_COUNT && rgba[i + 3] === 255 && rgba[i + 1] === 0 && rgba[i + 2] === 0 ? code : 0;
}

const mercY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));
const mercX = (lon: number): number => (lon * Math.PI) / 180;

/** How much of the coloured ground is one height and facing, and where the clearest piece of it is. */
export interface ZonePatch extends ZoneHit {
  /** Share of all classified pixels, 0 to 1. */
  share: number;
  /** A pixel of the largest connected part, as far from that part's edges as any: always this height and facing. */
  center: [number, number];
  /** How far, in pixels, that point is from the nearest ground of another kind. */
  clear: number;
  /** The longer side of the largest connected part, in pixels. */
  span: number;
}

/** Distance in pixels (3-4 chamfer) from every pixel to the nearest edge of its own patch. */
function edgeDistance(codes: Uint8Array, width: number, height: number): Int32Array {
  const d = new Int32Array(width * height);
  const BIG = 1 << 29;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const c = codes[i] as number;
      const inside = x > 0 && y > 0 && x < width - 1 && y < height - 1 && codes[i - 1] === c && codes[i + 1] === c && codes[i - width] === c && codes[i + width] === c;
      d[i] = c === 0 ? 0 : inside ? BIG : 3;
    }
  }
  const relax = (i: number, j: number, cost: number) => {
    if ((d[j] as number) + cost < (d[i] as number)) d[i] = (d[j] as number) + cost;
  };
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      relax(i, i - 1, 3);
      relax(i, i - width, 3);
      relax(i, i - width - 1, 4);
      relax(i, i - width + 1, 4);
    }
  }
  for (let y = height - 2; y > 0; y--) {
    for (let x = width - 2; x > 0; x--) {
      const i = y * width + x;
      relax(i, i + 1, 3);
      relax(i, i + width, 3);
      relax(i, i + width + 1, 4);
      relax(i, i + width - 1, 4);
    }
  }
  return d;
}

/** Every height and facing that has any ground in the image. Terrain only: no scores. */
export function zoneTerrain(raster: ZoneRasterData): ZonePatch[] {
  const { rgba, width, height, corners } = raster;
  const size = width * height;
  const codes = new Uint8Array(size);
  const counts = new Array<number>(ZONE_CODE_COUNT + 1).fill(0);
  let total = 0;
  for (let i = 0; i < size; i++) {
    const code = zoneCodeAt(rgba, width, height, i % width, Math.floor(i / width));
    if (code === 0) continue;
    codes[i] = code;
    counts[code] = (counts[code] as number) + 1;
    total += 1;
  }
  // Largest connected part (sides or corners touching) of each code.
  const seen = new Uint8Array(size);
  const largest = new Array<number[] | undefined>(ZONE_CODE_COUNT + 1);
  for (let start = 0; start < size; start++) {
    const code = codes[start] as number;
    if (code === 0 || seen[start]) continue;
    const part = [start];
    seen[start] = 1;
    for (let n = 0; n < part.length; n++) {
      const x = (part[n] as number) % width;
      const y = Math.floor((part[n] as number) / width);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          const j = yy * width + xx;
          if (!seen[j] && codes[j] === code) {
            seen[j] = 1;
            part.push(j);
          }
        }
      }
    }
    if (part.length > (largest[code]?.length ?? 0)) largest[code] = part;
  }
  const dist = edgeDistance(codes, width, height);
  const [tl, tr, , bl] = corners;
  const top = mercY(tl[1]);
  const bottom = mercY(bl[1]);
  return largest.flatMap((part, code) => {
    if (!part) return [];
    let mx = 0;
    let my = 0;
    let [x0, x1, y0, y1] = [width, 0, height, 0];
    for (const i of part) {
      const x = i % width;
      const y = Math.floor(i / width);
      mx += x;
      my += y;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    mx /= part.length;
    my /= part.length;
    // The deepest point; among equally deep ones, the nearest to the part's middle.
    const off = (i: number) => Math.hypot((i % width) - mx, Math.floor(i / width) - my);
    const best = part.reduce((a, b) => ((dist[b] as number) > (dist[a] as number) || (dist[b] === dist[a] && off(b) < off(a)) ? b : a));
    const lon = tl[0] + (((best % width) + 0.5) / width) * (tr[0] - tl[0]);
    const merc = top + ((Math.floor(best / width) + 0.5) / height) * (bottom - top);
    const lat = (Math.atan(Math.sinh(merc)) * 180) / Math.PI;
    return [{ ...(decodeZoneCode(code) as ZoneHit), share: (counts[code] as number) / total, center: [lon, lat] as [number, number], clear: (dist[best] as number) / 3, span: Math.max(x1 - x0, y1 - y0) + 1 }];
  });
}

/**
 * Pixel (column, row) of a longitude and latitude in an image whose corners are
 * top-left, top-right, bottom-right, bottom-left. MapLibre stretches an image source linearly in
 * Web Mercator, so the lookup does the same. Null outside the image.
 */
export function pixelAt(lon: number, lat: number, corners: ImageCorners, width: number, height: number): { x: number; y: number } | null {
  const [tl, tr, , bl] = corners;
  const ox = mercX(tl[0]);
  const oy = mercY(tl[1]);
  const ux = mercX(tr[0]) - ox;
  const uy = mercY(tr[1]) - oy;
  const vx = mercX(bl[0]) - ox;
  const vy = mercY(bl[1]) - oy;
  const det = ux * vy - uy * vx;
  if (det === 0 || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const px = mercX(lon) - ox;
  const py = mercY(lat) - oy;
  const u = (px * vy - py * vx) / det;
  const v = (py * ux - px * uy) / det;
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return null;
  return { x: Math.floor(u * width), y: Math.floor(v * height) };
}

export interface ZoneHit {
  band: BandKey;
  aspect: Aspect;
}

export interface ZoneRasterData {
  /** The decoded zone PNG, RGBA. */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  corners: ImageCorners;
}

/** The band and aspect under a map position, or null off the image or on an unclassified pixel. */
export function zoneAt(lon: number, lat: number, raster: ZoneRasterData): ZoneHit | null {
  const p = pixelAt(lon, lat, raster.corners, raster.width, raster.height);
  if (!p) return null;
  return decodeZoneCode(zoneCodeAt(raster.rgba, raster.width, raster.height, p.x, p.y));
}
