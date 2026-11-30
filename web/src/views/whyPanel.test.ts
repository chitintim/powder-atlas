import { describe, expect, it } from 'vitest';
import { renderWhy } from './whyPanel';
import type { Cell } from '../data/types';

describe('why panel product line', () => {
  it('uses ≈ because the parts shown are rounded', () => {
    const cell = {
      band: 'mid', aspect: 'N', score: 33, class: 'powder', flags: [], why: [], powder_depth_cm: 10, powder_depth_low_cm: 8, powder_depth_high_cm: 12, surface_density_kg_m3: 80,
      components: { depth: 0.5, density: 0.5, wind: 0.5, surface: 0.5, layering: 0.5, underneath: 0.5 },
    } as unknown as Cell;
    const el = document.createElement('div');
    renderWhy(el, cell, 1500);
    expect(el.textContent).toMatch(/× 100 ≈ 33/);
  });
});
