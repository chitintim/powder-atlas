/** Where the page's own numbers disagree, or a notice matters for safety, it says so plainly. */
import { afterEach, describe, expect, it } from 'vitest';
import type { BandSummary, Day } from '../data/types';
import { setPrefs, reloadPrefs } from '../lib/prefs';
import { noticeLink, NOTICE_TEXT, renderRecentLoading } from './avalancheSection';
import { renderGroundEvidence } from './provenance';
import { coverMismatch, spoilerItems } from './spoilers';

const band = (over: Partial<BandSummary> = {}): BandSummary =>
  ({ band: 'mid', new_snow_24h_cm: 10, new_snow_72h_cm: 20, rain_mm: 0, wind_max_kmh: 10, wind_dir_deg: 0, sunshine_h: 0, freezing_level_m: 500, ground_depth_cm: 4, ground_depth_source: 'model cell', ground_depth_date: '2026-12-21', ...over }) as BandSummary;
const day = (b: BandSummary): Day =>
  ({ date: '2026-12-22', kind: 'today', bands_summary: [b], cells: [{ band: 'mid', aspect: 'N', score: 72, class: 'powder', flags: [], powder_depth_cm: 35 }] }) as unknown as Day;
const SENTENCE = /^The weather model's grid square shows about 4\scm on the ground here, less than the 35\scm of powder modelled\. One of the two is wrong, so treat this score with extra doubt\.$/;

afterEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('less snow on the ground than the powder modelled', () => {
  it('is said for the weather model’s grid square only', () => {
    expect(coverMismatch(band(), 35)).toMatch(SENTENCE);
    expect(coverMismatch(band({ ground_depth_source: 'bulletin' }), 35)).toBeNull();
    expect(coverMismatch(band({ ground_depth_cm: 40 }), 35)).toBeNull();
    expect(coverMismatch(band({ ground_depth_cm: 34.8 }), 35)).toBeNull();
    expect(coverMismatch(band(), null)).toBeNull();
    expect(coverMismatch(undefined, 35)).toBeNull();
  });
  it('appears among the spoilers and beside the base-depth evidence, in the chosen units', () => {
    const d = day(band());
    const spot = { band: 'mid', aspect: 'N' } as const;
    expect(spoilerItems(d, spot).find((s) => s.id === 'cover-mismatch')?.text).toMatch(SENTENCE);
    expect(renderGroundEvidence(d, { base: 1, mid: 2, top: 3 }, spot).querySelector('.resort-ground-doubt')?.textContent).toMatch(SENTENCE);
    setPrefs({ units: { snow: 'in' } });
    expect(coverMismatch(band(), 35)).toContain('in on the ground');
  });
});

describe('the avalanche wording', () => {
  it('links the short notice to the avalanche section of About', () => {
    const a = noticeLink();
    expect(a.getAttribute('href')).toBe('#/about?s=avalanche');
    expect(a.textContent).toBe(NOTICE_TEXT);
  });
  it('keeps the design caveat in centimetres and drops the unit in inches', () => {
    const d = day(band());
    expect(renderRecentLoading(d).textContent).toContain('tens of cm');
    setPrefs({ units: { snow: 'in' } });
    const t = renderRecentLoading(d).textContent ?? '';
    expect(t).toContain('Might be wrong by many inches in complex terrain.');
    expect(t).not.toContain('tens of cm');
  });
});
