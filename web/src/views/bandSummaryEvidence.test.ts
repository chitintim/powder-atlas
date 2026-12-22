import { beforeEach, describe, expect, it } from 'vitest';
import type { BandKey } from '../data/types';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { sampleResort } from '../testing/sampleFixtures';
import { groundSourceText, groundLines, range, renderBandSummary, GROUND_NOTE } from './bandSummary';

const elev: Record<BandKey, number> = { base: 500, mid: 800, top: 1200 };
const day = () => structuredClone(sampleResort('kiroro').days[3]!);

describe('Snow by height', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
  });
  it('names the heights in plain words, upper first, with the heights', () => {
    const el = renderBandSummary(day(), elev);
    expect([...el.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual(['Measure', 'Upper mountain (1200\u00a0m)', 'Mid mountain (800\u00a0m)', 'Lower mountain (500\u00a0m)']);
    expect(el.querySelector('caption')?.textContent).toMatch(/^Snow by height for /);
    expect(el.querySelectorAll('tbody td')).toHaveLength(30);
  });
  it('follows the unit settings', () => {
    setPrefs({ units: { snow: 'in', temp: 'f', wind: 'mph', length: 'ft' } });
    const el = renderBandSummary(day(), elev);
    expect(el.querySelector('thead')?.textContent).toContain('3937\u00a0ft');
    const text = el.querySelector('tbody')?.textContent ?? '';
    expect(text).toMatch(/\d\u00a0in/);
    expect(text).not.toMatch(/\d\u00a0cm|km\/h|\u00a0°C/);
    expect(range(-4, -1)).toBe('25\u00a0°F to 30\u00a0°F');
  });
  it('words where a base-depth reading comes from', () => {
    expect(groundSourceText('bulletin', '2026-12-18')).toBe('from the official bulletin, 18 Dec');
    expect(groundSourceText('model cell', '2026-12-21')).toBe("from the weather model's grid square, 21 Dec");
    expect(groundSourceText(null, null)).toBe('source not stated');
  });
  it('shows base-depth evidence as evidence, never as powder, and omits it when absent', () => {
    const d = day();
    for (const b of d.bands_summary) delete b.ground_depth_cm;
    expect(renderBandSummary(d, elev).querySelector('.band-ground')).toBeNull();
    for (const b of d.bands_summary) {
      b.ground_depth_cm = b.band === 'top' ? 105 : 40;
      b.ground_depth_source = b.band === 'top' ? 'model cell' : 'bulletin';
      b.ground_depth_date = b.band === 'top' ? '2026-12-21' : '2026-12-18';
    }
    const el = renderBandSummary(d, elev);
    const block = el.querySelector('.band-ground')!;
    expect(block.textContent).toContain(GROUND_NOTE);
    expect(block.querySelector('[data-band="top"]')?.textContent).toContain("105\u00a0cm on the ground, from the weather model's grid square, 21 Dec");
    expect(block.querySelector('[data-band="base"]')?.textContent).toContain('from the official bulletin, 18 Dec');
    expect(block.textContent).not.toMatch(/powder day/);
    // the table itself is unchanged by the evidence
    expect(el.querySelectorAll('tbody td')).toHaveLength(30);
  });
  it('skips bands with source none or no number', () => {
    const d = day();
    const map = new Map(d.bands_summary.map((b) => [b.band, b]));
    map.get('top')!.ground_depth_cm = 20;
    map.get('top')!.ground_depth_source = 'none';
    map.get('mid')!.ground_depth_cm = null;
    expect(groundLines(map).find((g) => g.band === 'top' || g.band === 'mid')).toBeUndefined();
  });
});
