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
  it('puts the five header links in the nav, in order; the new pages are not in the nav yet', () => {
    expect(navRoutes().map((d) => [d.nav?.label, navHref(d)])).toEqual([
      ['Resorts', '#/'],
      ['Outlook', '#/outlook'],
      ['Trip planner (beta)', '#/trip'],
      ['How it works', '#/model'],
      ['About', '#/about'],
    ]);
  });
  it('marks Resorts as current on a resort page', () => {
    const home = findRoute('home');
    expect(home && isCurrentNav(home, parseHash('#/resort/kiroro'))).toBe(true);
    expect(home && isCurrentNav(home, parseHash('#/about'))).toBe(false);
  });
  it('lets the pages that need no forecast open without one', () => {
    expect(ROUTES.filter((d) => !d.needsStore).map((d) => d.name).sort()).toEqual(['model', 'more', 'trip']);
  });
});
