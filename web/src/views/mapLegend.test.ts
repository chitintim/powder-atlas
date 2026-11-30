import { describe, expect, it } from 'vitest';
import { renderMapLegend } from './mapLegend';

describe('map legend', () => {
  it('always carries the short disclaimer, so it shows inside the full-screen element', () => {
    for (const powder of [true, false]) {
      const el = renderMapLegend({ powder, runs: false, lifts: false, slope: false, runColour: 'score', scheme: 'europe', difficulties: [] });
      expect(el.textContent).toContain('Powder quality for skiing. Not a safety rating.');
    }
  });
});
