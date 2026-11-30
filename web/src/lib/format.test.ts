import { describe, expect, it } from 'vitest';
import { formatCm } from './format';

describe('formatCm', () => {
  it('rounds to whole centimetres', () => expect(formatCm(12.4)).toBe('12 cm'));
  it('handles zero and negatives', () => {
    expect(formatCm(0)).toBe('0 cm');
    expect(formatCm(-3)).toBe('0 cm');
  });
  it('flags trace amounts', () => expect(formatCm(0.4)).toBe('<1 cm'));
  it('handles non-finite input', () => expect(formatCm(NaN)).toBe('–'));
});
