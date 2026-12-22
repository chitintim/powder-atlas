import { beforeEach, describe, expect, it } from 'vitest';
import type { BandSummary, Cell, Day } from '../data/types';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { sampleResort } from '../testing/sampleFixtures';
import { groundEvidence, NOTHING_OBVIOUS, renderSpoilers, spoilerItems, THIN_COVER_CM } from './spoilers';

const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i;

const band = (k: BandSummary['band'], over: Partial<BandSummary> = {}): BandSummary => ({
  band: k, new_snow_24h_cm: 10, new_snow_72h_cm: 20, new_snow_density_kg_m3: 70, refill_lift_hours_cm: 0, temp_min_c: -8, temp_max_c: -3, wet_bulb_max_c: -5,
  wind_max_kmh: 10, wind_dir_deg: 270, rain_mm: 0, freezing_level_m: 800, sunshine_h: 1, ground_depth_cm: 120, ground_depth_source: 'bulletin', ground_depth_date: '2026-12-18', ...over,
});
const cell = (over: Partial<Cell> = {}): Cell => ({ band: 'mid', aspect: 'N', score: 70, class: 'powder', flags: [], why: [], powder_depth_cm: 20, ...over }) as unknown as Cell;
const day = (over: Partial<Day> = {}): Day =>
  ({ date: '2026-12-26', kind: 'forecast', headline: '', confidence: 'medium', bands_summary: [band('base'), band('mid'), band('top')], cells: [cell()], ...over }) as Day;
const spot = { band: 'mid', aspect: 'N' } as const;

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('what could spoil it: the items', () => {
  it('is empty on a calm, cold, snowy day', () => {
    expect(spoilerItems(day(), spot)).toEqual([]);
    expect(renderSpoilers(day(), spot).textContent).toContain(NOTHING_OBVIOUS);
  });
  it('rain: names the highest height with rain and the freezing level', () => {
    const d = day({ bands_summary: [band('base', { rain_mm: 6 }), band('mid', { rain_mm: 2.4, freezing_level_m: 1600 }), band('top')] });
    const rain = spoilerItems(d, spot).find((i) => i.id === 'rain');
    expect(rain?.text).toMatch(/^Rain in the forecast up to the mid mountain \(about 2\.4\smm at the mid mountain\)\. The freezing level reaches about 1600\sm\.$/);
    expect(rain?.term?.id).toBe('rain-line');
    const all = day({ bands_summary: [band('base', { rain_mm: 6 }), band('mid', { rain_mm: 4 }), band('top', { rain_mm: 3 })] });
    expect(spoilerItems(all, spot).find((i) => i.id === 'rain')?.text).toContain('all the way up the mountain');
  });
  it('wind: from 45 km/h it is a mention, from 60 km/h lifts can be on hold', () => {
    const mk = (kmh: number) => day({ bands_summary: [band('base'), band('mid'), band('top', { wind_max_kmh: kmh })] });
    expect(spoilerItems(mk(40), spot)).toEqual([]);
    const mild = spoilerItems(mk(50), spot).find((i) => i.id === 'wind');
    expect(mild?.text).toMatch(/^Wind up to about 50\skm\/h on the upper mountain\.$/);
    expect(mild?.term).toBeUndefined();
    const strong = spoilerItems(mk(75), spot).find((i) => i.id === 'wind');
    expect(strong?.text).toContain('Exposed lifts can be put on hold.');
    expect(strong?.term?.id).toBe('wind-hold');
  });
  it('crust and flags come from the chosen spot, not the whole mountain', () => {
    const d = day({ cells: [cell({ class: 'sun_crust', flags: ['sun_affected'] }), cell({ aspect: 'S', class: 'powder', flags: [] })] });
    const ids = spoilerItems(d, spot).map((i) => i.id);
    expect(ids).toContain('crust');
    expect(ids).toContain('flag-sun_affected');
    expect(spoilerItems(d, { band: 'mid', aspect: 'S' }).map((i) => i.id)).not.toContain('crust');
    expect(spoilerItems(d, spot).find((i) => i.id === 'crust')?.text).toContain('(mid mountain, north-facing)');
  });
  it('rain on snow after a crust is not said twice', () => {
    const d = day({ cells: [cell({ class: 'rain_crust', flags: ['rain_on_snow', 'refrozen'] })] });
    expect(spoilerItems(d, spot).map((i) => i.id)).toEqual(['crust']);
  });
  it('sun: only on a sunny facing with enough sun hours', () => {
    const sunny = day({ cells: [cell({ aspect: 'S' })], bands_summary: [band('base'), band('mid', { sunshine_h: 7 }), band('top')] });
    expect(spoilerItems(sunny, { band: 'mid', aspect: 'S' }).find((i) => i.id === 'sun')?.text).toMatch(/^About 7 hours of sun on south-facing slopes on the mid mountain\./);
    expect(spoilerItems(sunny, { band: 'mid', aspect: 'N' }).map((i) => i.id)).not.toContain('sun');
  });
  it('thin cover: the flag or low base-depth evidence, shown with its source and date and never as powder', () => {
    const thin = day({ cells: [cell({ flags: ['thin_cover_unknown'] })], bands_summary: [band('base'), band('mid', { ground_depth_cm: 12, ground_depth_source: 'model cell', ground_depth_date: '2026-12-26' }), band('top')] });
    const item = spoilerItems(thin, spot).find((i) => i.id === 'thin');
    expect(item?.text).toContain("about 12\u00a0cm, from the weather model's grid square, 26 Dec.");
    expect(item?.text).not.toMatch(/powder/i);
    const lowOnly = day({ bands_summary: [band('base'), band('mid', { ground_depth_cm: THIN_COVER_CM - 1 }), band('top')] });
    expect(spoilerItems(lowOnly, spot).map((i) => i.id)).toContain('thin');
    const deep = day({ bands_summary: [band('base'), band('mid', { ground_depth_cm: THIN_COVER_CM }), band('top')] });
    expect(spoilerItems(deep, spot).map((i) => i.id)).not.toContain('thin');
  });
  it('lift notes are listed as they came, with the standing line', () => {
    const d = day({ lift_notes: ['Upper lifts often hold in this wind.'] });
    expect(spoilerItems(d, spot).map((i) => i.text)).toEqual(['Upper lifts often hold in this wind.']);
    const el = renderSpoilers(d, spot);
    expect(el.textContent).toContain('Check the resort');
    expect(el.querySelectorAll('li')).toHaveLength(1);
  });
  it('the weather context sits under the list as an h3', () => {
    const d = day({ context: [{ text: 'Winds at about 1,500 m will be from the west.', basis: 'description', source: null }] });
    const el = renderSpoilers(d, spot);
    expect(el.querySelector('h3.context-title')?.textContent).toBe('The weather behind it');
    expect(el.querySelector('h2')).toBeNull();
  });
  it('units follow the settings', () => {
    const d = day({ bands_summary: [band('base'), band('mid'), band('top', { wind_max_kmh: 80 })] });
    setPrefs({ units: { wind: 'mph' } });
    expect(spoilerItems(d, spot).find((i) => i.id === 'wind')?.text).toMatch(/about 50\smph/);
  });
  it('never uses the avalanche words, on every sample day and every spot', () => {
    let n = 0;
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      for (const d of sampleResort(id).days) {
        for (const c of d.cells) {
          for (const it of spoilerItems(d, c)) {
            n += 1;
            expect(it.text).not.toMatch(BANNED);
            expect(it.text).not.toMatch(/avalanche/i);
          }
        }
      }
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe('ground evidence', () => {
  it('needs a number and a source', () => {
    expect(groundEvidence(band('mid'))).toEqual({ cm: 120, source: 'from the official bulletin', date: '18 Dec' });
    expect(groundEvidence(band('mid', { ground_depth_source: 'none' }))).toBeNull();
    expect(groundEvidence(band('mid', { ground_depth_cm: null }))).toBeNull();
    expect(groundEvidence(undefined)).toBeNull();
  });
});
