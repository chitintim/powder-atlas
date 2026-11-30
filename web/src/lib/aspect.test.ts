import { describe, expect, it } from 'vitest';
import { aspectLabel } from './aspect';

describe('aspectLabel', () => {
  it('maps cardinal points', () => {
    expect(aspectLabel(0)).toBe('N');
    expect(aspectLabel(90)).toBe('E');
    expect(aspectLabel(180)).toBe('S');
    expect(aspectLabel(270)).toBe('W');
  });
  it('wraps around north', () => {
    expect(aspectLabel(359)).toBe('N');
    expect(aspectLabel(-45)).toBe('NW');
    expect(aspectLabel(720)).toBe('N');
  });
  it('splits at the 22.5 degree boundary', () => {
    expect(aspectLabel(22)).toBe('N');
    expect(aspectLabel(23)).toBe('NE');
  });
});
