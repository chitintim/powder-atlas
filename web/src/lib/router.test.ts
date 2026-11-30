import { describe, expect, it } from 'vitest';
import { buildHash, parseHash } from './router';

describe('router', () => {
  it('treats a bare fragment as an in-page anchor, not a route', () => {
    expect(parseHash('#main')).toEqual({ name: 'anchor', id: 'main' });
    expect(parseHash('#avalanche-heading')).toEqual({ name: 'anchor', id: 'avalanche-heading' });
    expect(parseHash('#/nope')).toEqual({ name: 'notfound', path: '/nope' });
  });
  it('parses the three pages', () => {
    expect(parseHash('')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/about')).toEqual({ name: 'about' });
    expect(parseHash('#/trip')).toEqual({ name: 'trip' });
    expect(parseHash('#/resort/val-disere')).toEqual({ name: 'resort', id: 'val-disere', day: null });
  });
  it('parses day offsets; old date links and bad values fall back to today', () => {
    expect(parseHash('#/?region=hokkaido&day=+1')).toEqual({ name: 'home', region: 'hokkaido', day: 1 });
    expect(parseHash('#/?day=%2B2')).toEqual({ name: 'home', region: null, day: 2 });
    expect(parseHash('#/resort/kiroro?day=-3')).toEqual({ name: 'resort', id: 'kiroro', day: -3 });
    expect(parseHash('#/resort/kiroro?day=0')).toEqual({ name: 'resort', id: 'kiroro', day: 0 });
    expect(parseHash('#/resort/kiroro?day=2026-12-01')).toEqual({ name: 'resort', id: 'kiroro', day: null });
    expect(parseHash('#/?day=7')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/?day=-4')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/resort/kiroro?day=tomorrow')).toEqual({ name: 'resort', id: 'kiroro', day: null });
  });
  it('writes the offset as ?day=+1 and leaves today out', () => {
    expect(buildHash({ name: 'home', region: null, day: 1 })).toBe('#/?day=+1');
    expect(buildHash({ name: 'home', region: 'hokkaido', day: -2 })).toBe('#/?region=hokkaido&day=-2');
    expect(buildHash({ name: 'resort', id: 'kiroro', day: 0 })).toBe('#/resort/kiroro');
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
    for (const h of ['#/', '#/about', '#/trip', '#/resort/kiroro', '#/resort/kiroro?day=+1', '#/?region=french-alps&day=-3']) {
      expect(buildHash(parseHash(h))).toBe(h);
    }
  });
});

describe('model route', () => {
  it('parses and builds #/model', async () => {
    const { parseHash, buildHash } = await import('./router');
    expect(parseHash('#/model')).toEqual({ name: 'model' });
    expect(buildHash({ name: 'model' })).toBe('#/model');
  });
});
