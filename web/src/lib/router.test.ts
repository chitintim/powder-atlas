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

describe('new routes and absolute dates', () => {
  it('parses and builds the resorts and more pages', () => {
    expect(parseHash('#/resorts')).toEqual({ name: 'resorts', q: null });
    expect(parseHash('#/resorts?q=nise%20ko')).toEqual({ name: 'resorts', q: 'nise ko' });
    expect(buildHash({ name: 'resorts', q: 'nise ko' })).toBe('#/resorts?q=nise%20ko');
    expect(buildHash({ name: 'resorts', q: null })).toBe('#/resorts');
    expect(parseHash('#/more')).toEqual({ name: 'more' });
    expect(buildHash({ name: 'more' })).toBe('#/more');
  });
  it('parses compare ids, drops bad ones and caps the list at four', () => {
    expect(parseHash('#/compare?r=kiroro,niseko,hakkoda')).toEqual({ name: 'compare', ids: ['kiroro', 'niseko', 'hakkoda'], day: null });
    expect(parseHash('#/compare?r=a,A!,b,a&day=+2')).toEqual({ name: 'compare', ids: ['a', 'b'], day: 2 });
    expect(parseHash('#/compare?r=a,b,c,d,e,f').name).toBe('compare');
    expect((parseHash('#/compare?r=a,b,c,d,e,f') as { ids: string[] }).ids).toEqual(['a', 'b', 'c', 'd']);
    expect(parseHash('#/compare')).toEqual({ name: 'compare', ids: [], day: null });
    expect(buildHash({ name: 'compare', ids: ['a', 'b'], day: 1 })).toBe('#/compare?r=a,b&day=+1');
    expect(buildHash({ name: 'compare', ids: [], day: null })).toBe('#/compare');
  });
  it('parses the best-days range and ignores bad dates', () => {
    expect(parseHash('#/best?from=2026-12-26&to=2026-12-28&region=hokkaido')).toEqual({ name: 'best', from: '2026-12-26', to: '2026-12-28', region: 'hokkaido' });
    expect(parseHash('#/best?from=2026-02-30&to=x')).toEqual({ name: 'best', from: null, to: null, region: null });
    expect(buildHash({ name: 'best', from: '2026-12-26', to: '2026-12-28', region: 'hokkaido' })).toBe('#/best?from=2026-12-26&to=2026-12-28&region=hokkaido');
    expect(buildHash({ name: 'best', from: null, to: null, region: null })).toBe('#/best');
  });
  it('reads an absolute date on home, resort, outlook and compare; a route has a date key only when the link had a valid one', () => {
    expect(parseHash('#/?date=2026-12-24')).toEqual({ name: 'home', region: null, day: null, date: '2026-12-24' });
    expect(parseHash('#/resort/kiroro?date=2026-12-24')).toEqual({ name: 'resort', id: 'kiroro', day: null, date: '2026-12-24' });
    expect(parseHash('#/outlook?date=2026-12-24')).toMatchObject({ name: 'outlook', date: '2026-12-24' });
    expect(parseHash('#/compare?r=a,b&date=2026-12-24')).toEqual({ name: 'compare', ids: ['a', 'b'], day: null, date: '2026-12-24' });
    expect('date' in parseHash('#/resort/kiroro?date=2026-12-99')).toBe(false);
    expect('date' in parseHash('#/resort/kiroro?date=tomorrow')).toBe(false);
  });
  it('keeps both date and day when a link has both (views let date win) and old day links alone', () => {
    expect(parseHash('#/resort/kiroro?day=+2&date=2026-12-24')).toEqual({ name: 'resort', id: 'kiroro', day: 2, date: '2026-12-24' });
    expect(parseHash('#/resort/kiroro?day=+2')).toEqual({ name: 'resort', id: 'kiroro', day: 2 });
  });
  it('writes date after region and day, and round-trips', () => {
    expect(buildHash({ name: 'home', region: 'hokkaido', day: 1, date: '2026-12-24' })).toBe('#/?region=hokkaido&day=+1&date=2026-12-24');
    expect(buildHash({ name: 'resort', id: 'kiroro', day: null, date: '2026-12-24' })).toBe('#/resort/kiroro?date=2026-12-24');
    expect(buildHash({ name: 'resort', id: 'kiroro', day: null, date: null })).toBe('#/resort/kiroro');
    for (const h of ['#/resorts?q=kiroro', '#/more', '#/compare?r=a,b&day=+1', '#/compare?r=a,b,c&date=2026-12-24', '#/best?from=2026-12-26&to=2026-12-28', '#/resort/kiroro?date=2026-12-24', '#/?region=french-alps&date=2026-12-24', '#/outlook?sort=snow&date=2026-12-24']) {
      expect(buildHash(parseHash(h))).toBe(h);
    }
  });
});

describe('home choices in the address', () => {
  it('reads the sort, the weekend and the map, and ignores what it does not know', () => {
    expect(parseHash('#/?sort=3')).toEqual({ name: 'home', region: null, day: null, sort: '3' });
    expect(parseHash('#/?weekend=1&map=today')).toEqual({ name: 'home', region: null, day: null, weekend: true, map: 'today' });
    expect(parseHash('#/?sort=7&weekend=yes&map=7')).toEqual({ name: 'home', region: null, day: null });
    expect(parseHash('#/?sort=chance&map=')).toEqual({ name: 'home', region: null, day: null });
  });
  it('writes them after the date and round-trips', () => {
    for (const h of ['#/?sort=5', '#/?weekend=1', '#/?map=score', '#/?region=french-alps&date=2026-12-24&sort=3&map=5']) expect(buildHash(parseHash(h))).toBe(h);
    expect(buildHash({ name: 'home', region: null, day: null })).toBe('#/');
  });
});
