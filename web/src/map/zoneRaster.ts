/**
 * Canvas side of the powder-map layer: fetch a zone PNG, draw it with image smoothing off,
 * read the pixels once, and turn a recoloured pixel array back into an image URL for the map.
 * Loaded lazily with the map; the colour decisions are in lib/zones.ts.
 */
import type { ZoneRasterHandle } from './terrainMapTypes';

async function decode(url: string): Promise<ImageBitmap | HTMLImageElement> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`zone image: HTTP ${res.status}`);
  const blob = await res.blob();
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('zone image: no 2D canvas');
  return ctx;
}

/** Fetch and decode the class image once. The returned handle paints recoloured pixels without touching the network again. */
export async function loadZoneRaster(url: string, width: number, height: number): Promise<ZoneRasterHandle> {
  const img = await decode(url);
  if (img.width !== width || img.height !== height) {
    const message = `zone image is ${img.width}x${img.height}, expected ${width}x${height}`;
    if ('close' in img) img.close();
    throw new Error(message);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = context(canvas);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0);
  if ('close' in img) img.close();
  const classes = ctx.getImageData(0, 0, width, height).data;
  const out = new ImageData(width, height);
  return {
    width,
    height,
    rgba: new Uint8ClampedArray(classes),
    toUrl(coloured) {
      out.data.set(coloured);
      ctx.putImageData(out, 0, 0);
      return canvas.toDataURL('image/png');
    },
  };
}
