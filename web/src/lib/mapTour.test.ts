import { describe, expect, it } from 'vitest';
import { captionHolds } from './mapTour';

describe('captionHolds', () => {
  const stop = { band: 'mid', aspect: 'N' } as const;
  it('keeps a caption only when the ground seen is the height and facing it names', () => {
    expect(captionHolds(stop, { band: 'mid', aspect: 'N' })).toBe(true);
    expect(captionHolds(stop, { band: 'top', aspect: 'N' })).toBe(false);
    expect(captionHolds(stop, { band: 'mid', aspect: 'NE' })).toBe(false);
    expect(captionHolds(stop, null)).toBe(false);
  });
});
