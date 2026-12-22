import { describe, expect, it } from 'vitest';
import { ROUTES, findRoute, isCurrentNav, navHref, navRoutes } from './routes';
import { parseHash } from './lib/router';

describe('route table', () => {
  it('has one entry per page route, with unique names and paths', () => {
    const names = ROUTES.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(ROUTES.map((d) => d.path)).size).toBe(ROUTES.length);
    for (const n of ['home', 'outlook', 'resort', 'trip', 'model', 'about', 'resorts', 'more', 'compare', 'best']) expect(findRoute(n as never), n).toBeDefined();
    expect(findRoute('anchor')).toBeUndefined();
    expect(findRoute('notfound')).toBeUndefined();
  });
  it('puts the four destinations in the nav, in order, with the other pages reached through them', () => {
    expect(navRoutes().map((d) => [d.nav?.label, navHref(d)])).toEqual([
      ['Best snow', '#/'],
      ['Resorts', '#/resorts'],
      ['Trips', '#/trip'],
      ['More', '#/more'],
    ]);
  });
  it('marks Resorts as current on a resort page', () => {
    const resorts = findRoute('resorts');
    expect(resorts && isCurrentNav(resorts, parseHash('#/resort/kiroro'))).toBe(true);
    expect(resorts && isCurrentNav(resorts, parseHash('#/about'))).toBe(false);
  });
  it('keeps the current tab for the sub-pages', () => {
    const current = (hash: string) => navRoutes().filter((d) => isCurrentNav(d, parseHash(hash))).map((d) => d.nav?.label);
    expect(current('#/outlook')).toEqual(['Best snow']);
    expect(current('#/compare?r=kiroro')).toEqual(['Trips']);
    expect(current('#/best')).toEqual(['Trips']);
    expect(current('#/model?s=good')).toEqual(['More']);
    expect(current('#/about')).toEqual(['More']);
  });
  it('lets the pages that need no forecast open without one', () => {
    expect(ROUTES.filter((d) => !d.needsStore).map((d) => d.name).sort()).toEqual(['model', 'more', 'trip']);
  });
});
