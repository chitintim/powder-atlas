import { describe, expect, it } from 'vitest';
import { buildHash, parseHash } from './router';

describe('router', () => {
  it('parses the three pages', () => {
    expect(parseHash('')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/about')).toEqual({ name: 'about' });
    expect(parseHash('#/resort/val-disere')).toEqual({ name: 'resort', id: 'val-disere', day: null });
  });
  it('parses query values and ignores bad dates', () => {
    expect(parseHash('#/?region=hokkaido&day=2026-12-01')).toEqual({ name: 'home', region: 'hokkaido', day: '2026-12-01' });
    expect(parseHash('#/resort/kiroro?day=2026-12-01')).toEqual({ name: 'resort', id: 'kiroro', day: '2026-12-01' });
    expect(parseHash('#/resort/kiroro?day=tomorrow')).toEqual({ name: 'resort', id: 'kiroro', day: null });
  });
  it('tolerates a trailing slash', () => {
    expect(parseHash('#/about/')).toEqual({ name: 'about' });
  });
  it('rejects odd resort ids and unknown paths', () => {
    expect(parseHash('#/resort/')).toMatchObject({ name: 'notfound' });
    expect(parseHash('#/resort/../etc')).toMatchObject({ name: 'notfound' });
    expect(parseHash('#/nope')).toEqual({ name: 'notfound', path: '/nope' });
  });
  it('round-trips', () => {
    for (const h of ['#/', '#/about', '#/resort/kiroro', '#/resort/kiroro?day=2026-12-01', '#/?region=french-alps&day=2026-11-30']) {
      expect(buildHash(parseHash(h))).toBe(h);
    }
  });
});
