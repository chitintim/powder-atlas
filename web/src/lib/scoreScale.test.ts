import { describe, expect, it } from 'vitest';
import { SCORE_STEPS, contrastRatio, scoreLabel, scoreStep } from './scoreScale';

describe('score scale', () => {
  it.each([
    [0, 'poor'], [19, 'poor'], [20, 'fair'], [39, 'fair'], [40, 'good'], [59, 'good'],
    [60, 'very good'], [79, 'very good'], [80, 'exceptional'], [100, 'exceptional'],
  ])('score %i is %s', (score, label) => {
    expect(scoreLabel(score)).toBe(label);
  });
  it('clamps and rounds odd input', () => {
    expect(scoreLabel(-5)).toBe('poor');
    expect(scoreLabel(250)).toBe('exceptional');
    expect(scoreLabel(19.6)).toBe('fair');
    expect(scoreLabel(Number.NaN)).toBe('poor');
  });
  it('steps cover 0..100 without gaps or overlap', () => {
    for (let s = 0; s <= 100; s++) {
      expect(SCORE_STEPS.filter((st) => s >= st.min && s <= st.max)).toHaveLength(1);
    }
  });
  it('text on every fill has at least 4.5:1 contrast', () => {
    for (const st of SCORE_STEPS) expect(contrastRatio(st.ink, st.fill)).toBeGreaterThanOrEqual(4.5);
  });
  it('fills get darker as the score rises (greyscale-safe ordering)', () => {
    const lum = (hex: string) => contrastRatio(hex, '#000000');
    const values = SCORE_STEPS.map((s) => lum(s.fill));
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeLessThan(values[i - 1] as number);
  });
  it('neighbouring fills differ enough to tell apart', () => {
    for (let i = 1; i < SCORE_STEPS.length; i++) {
      expect(contrastRatio((SCORE_STEPS[i] as { fill: string }).fill, (SCORE_STEPS[i - 1] as { fill: string }).fill)).toBeGreaterThan(1.3);
    }
    expect(scoreStep(50).id).toBe('good');
  });
  it('UI colour pairs meet contrast', () => {
    expect(contrastRatio('#142033', '#f3f6fa')).toBeGreaterThan(14);
    expect(contrastRatio('#4d5b70', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#1d5e9e', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#a5b1c2', '#151d2a')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#8fbdea', '#151d2a')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#0d121a', '#8fbdea')).toBeGreaterThanOrEqual(4.5);
  });
});
