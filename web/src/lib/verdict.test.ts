import { describe, expect, it } from 'vitest';
import type { Cell, Day } from '../data/types';
import { sampleResort } from '../testing/sampleFixtures';
import { bestCell, bestLineText, bestSpotWords, facing, groundSourceWords, shortDate, sureReason, sureWord, verdictSentence } from './verdict';

/** The words wording.test.ts bans outside the avalanche section. */
const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i;

const cell = (over: Partial<Cell>): Cell =>
  ({ band: 'top', aspect: 'N', score: 80, class: 'cold_powder', flags: [], why: [], powder_depth_cm: 30, ...over }) as unknown as Cell;
const day = (cells: Cell[], over: Partial<Day> = {}): Day => ({ date: '2026-12-26', kind: 'forecast', headline: 'x', confidence: 'medium', bands_summary: [], cells, ...over }) as Day;

describe('verdict sentence', () => {
  it('names the snow, the height, the facing and how sure', () => {
    expect(verdictSentence(day([cell({}), cell({ score: 10, band: 'base' })], { confidence: 'medium' }))).toBe('Cold, dry powder on the upper mountain, best on north-facing slopes.');
    expect(verdictSentence(day([cell({ band: 'mid', aspect: 'SE', class: 'powder' })], { confidence: 'high' }))).toBe('Soft powder on the mid mountain, best on south-east-facing slopes.');
    expect(verdictSentence(day([cell({ class: 'wet_snow', band: 'base', aspect: 'W' })], { confidence: 'low' }))).toBe('Wet, sticky snow on the lower mountain, best on west-facing slopes.');
  });
  it('adds at most one flag clause', () => {
    const s = verdictSentence(day([cell({ flags: ['wind_affected', 'rain_on_snow'] })]));
    expect(s).toContain('Rain has fallen on the snow.');
    expect(s).not.toContain('Wind has moved');
  });
  it('a dry day and a day without data say so plainly', () => {
    expect(verdictSentence(day([cell({ class: 'firm', score: 5, powder_depth_cm: 0 })], { confidence: 'high' }))).toBe('No fresh snow in the last days. We do not know the state of the old snow.');
    expect(verdictSentence(day([cell({ class: 'unknown', score: 0 })]))).toBe('We have no snow data for this day.');
    expect(verdictSentence(day([]))).toBe('No snow data for this day.');
  });
  it('picks the best cell, first on a tie', () => {
    const d = day([cell({ score: 50, band: 'base' }), cell({ score: 70, band: 'mid' }), cell({ score: 70, band: 'top' })]);
    expect(bestCell(d).band).toBe('mid');
    expect(bestSpotWords(bestCell(d))).toBe('mid mountain, north-facing');
    expect(bestLineText(d)).toBe('Best: mid mountain, north-facing.');
    expect(facing('NE')).toBe('north-east-facing');
  });
  it('how sure: three words and one reason each', () => {
    expect(['high', 'medium', 'low'].map((c) => sureWord(c as 'high'))).toEqual(['Pretty sure', 'Fairly sure', 'Not very sure']);
    const reasons = (['past', 'today', 'forecast'] as const).flatMap((kind) => (['high', 'medium', 'low'] as const).map((confidence) => sureReason({ kind, confidence })));
    expect(new Set(reasons).size).toBe(6);
    for (const r of reasons) expect(r).toMatch(/\.$/);
  });
  it('never uses the avalanche words and never speaks about avalanches, on every sample day', () => {
    const texts: string[] = [];
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      for (const d of sampleResort(id).days) texts.push(verdictSentence(d), bestLineText(d), sureReason(d));
    }
    expect(texts.length).toBeGreaterThan(100);
    for (const t of texts) {
      expect(t).not.toMatch(BANNED);
      expect(t).not.toMatch(/avalanche|powder depth|cm of powder/i);
    }
  });
  it('every class and flag phrase avoids the banned words', () => {
    const classes = ['cold_powder', 'powder', 'heavy_powder', 'settled_powder', 'wind_affected', 'wind_slab', 'dust_on_crust', 'sun_crust', 'melt_freeze_crust', 'rain_crust', 'wet_snow', 'firm', 'unknown'] as const;
    for (const c of classes) expect(verdictSentence(day([cell({ class: c, powder_depth_cm: 5, flags: ['rain_snow_line_near'] })]))).not.toMatch(BANNED);
  });
});

describe('base-depth words', () => {
  it('names the source in words and formats the date', () => {
    expect(groundSourceWords('bulletin')).toBe('from the official bulletin');
    expect(groundSourceWords('model cell')).toBe("from the weather model's grid square");
    expect(groundSourceWords('none')).toBeNull();
    expect(groundSourceWords(undefined)).toBeNull();
    expect(shortDate('2026-12-18')).toBe('18 Dec');
    expect(shortDate('2026-02-03')).toBe('3 Feb');
    expect(shortDate('nope')).toBeNull();
    expect(shortDate(null)).toBeNull();
  });
});
