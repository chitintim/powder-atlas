import { describe, expect, it } from 'vitest';
import type { SlopeEntry } from '../data/types';
import { cornersFromBounds, cornersInOrder, resolutionMetres, slopeCaveat, slopeClassShort, slopeClassWords, slopeImageUrl, slopeLegend, slopeSpec, slopeSwatchCss } from './slopeOverlay';

const entry: SlopeEntry = {
  png: 'slope/kiroro.png',
  corners: [[140.9, 43.1], [141.1, 43.1], [141.1, 43.0], [140.9, 43.0]],
  ground_resolution_m: 14.04,
  dem_source: 'mapterhorn z12',
  classes: [
    { min_deg: 30, max_deg: 35, color: '#c0a0f6', alpha: 0.7 },
    { min_deg: 35, max_deg: 40, color: '#9a52ec', alpha: 0.72 },
    { min_deg: 40, max_deg: 45, color: '#7a26d0', alpha: 0.74 },
    { min_deg: 45, max_deg: null, color: '#5f14b4', alpha: 0.75 },
  ],
  share_by_class: {},
};

describe('corner order', () => {
  it('orders a bounding box top-left, top-right, bottom-right, bottom-left', () => {
    const c = cornersFromBounds(1, 2, 3, 4);
    expect(c).toEqual([[1, 4], [3, 4], [3, 2], [1, 2]]);
    expect(cornersInOrder(c)).toBe(true);
  });
  it('rejects corners in the wrong order', () => {
    expect(cornersInOrder([[3, 4], [1, 4], [1, 2], [3, 2]])).toBe(false);
    expect(cornersInOrder([[1, 2], [3, 2], [3, 4], [1, 4]])).toBe(false);
  });
  it('the committed-style entry is in order', () => {
    expect(cornersInOrder(entry.corners)).toBe(true);
  });
});

describe('slope legend and caveat', () => {
  it('names four classes in words and degrees', () => {
    const rows = slopeLegend(entry);
    expect(rows.map((r) => r.words)).toEqual(['30 to 35 degrees', '35 to 40 degrees', '40 to 45 degrees', 'Over 45 degrees']);
    expect(rows.map((r) => r.short)).toEqual(['30–35°', '35–40°', '40–45°', 'over 45°']);
    expect(slopeClassWords(entry.classes[3] as never)).toBe('Over 45 degrees');
    expect(slopeClassShort(entry.classes[0] as never)).toBe('30–35°');
  });
  it('prints the caveat verbatim with the rounded resolution', () => {
    expect(slopeCaveat(entry)).toBe(
      'Slope angle is computed from a digital elevation model with about 14 m resolution. Short steep rolls, cliffs and gullies smaller than that are smoothed out, so real slopes can be steeper than shown. This layer is terrain information only. It is not an avalanche forecast. Terrain outside the steep areas shown can still avalanche.',
    );
    expect(resolutionMetres({ ground_resolution_m: 26.8 })).toBe(27);
    expect(resolutionMetres({ ground_resolution_m: 0.2 })).toBe(1);
  });
  it('swatch colour is the class colour at the displayed alpha', () => {
    expect(slopeSwatchCss('#ff0000', 1)).toBe('rgba(255, 0, 0, 0.8)');
  });
});

describe('image url', () => {
  it('resolves the png under terrain/ next to the page', () => {
    expect(slopeImageUrl('slope/kiroro.png', 'https://example.org/powder/')).toBe('https://example.org/powder/terrain/slope/kiroro.png');
    expect(slopeSpec(entry, 'http://localhost/').coordinates).toBe(entry.corners);
  });
});
