/**
 * The route table: one entry per page. The shell (app.ts) reads it to build the navigation and to make the view for
 * the current hash; a new page is one entry here plus its view file, and nothing in app.ts.
 *
 * - `path` is the hash path ('/' is #/). `lib/router.ts` parses the hash into a `Route`; this table maps its `name` to a view.
 * - `nav` (optional) puts the page in the header navigation, in table order. `also` lists other route names that
 *   keep the entry highlighted (a resort page highlights Resorts).
 * - `needsStore`: false for pages that work without a forecast (they get `store: null` when none loaded).
 * - `create` builds the view. Eager pages call their factory directly; lazy ones go through `createLazyView` with a
 *   dynamic import, so their code and CSS load only when the page is opened.
 */
import type { Route, RouteName } from './lib/router';
import { createAboutView } from './views/about';
import { createHomeView } from './views/home';
import { createLazyView } from './views/lazyView';
import { createResortView } from './views/resort';
import type { ShellContext, View, ViewContext } from './views/types';

/** Routes that have a page (a bare #fragment and an unknown path are handled by the shell). */
export type PageRouteName = Exclude<RouteName, 'anchor' | 'notfound'>;
type Named<N extends PageRouteName> = Extract<Route, { name: N }>;

export interface NavMeta {
  label: string;
  /** An icon id for the tab bar (the shell owner decides what it names). */
  icon?: string;
  /** Other routes that keep this entry marked as the current page. */
  also?: readonly PageRouteName[];
}

export interface RouteDef<N extends PageRouteName = PageRouteName> {
  name: N;
  path: string;
  nav?: NavMeta;
  needsStore: boolean;
  create(env: ShellContext, route: Named<N>): View;
}

export type AnyRouteDef = { [N in PageRouteName]: RouteDef<N> }[PageRouteName];

function def<N extends PageRouteName>(d: RouteDef<N>): RouteDef<N> {
  return d;
}

/** The context for a page that needs the forecast; the shell has already shown the error or no-data page when there is none. */
function viewContext(env: ShellContext): ViewContext {
  if (!env.store) throw new Error('This page needs the forecast data.');
  return { store: env.store, session: env.session, replaceHash: env.replaceHash, ...(env.now ? { now: env.now } : {}) };
}

export const ROUTES: readonly AnyRouteDef[] = [
  def({
    name: 'home',
    path: '/',
    nav: { label: 'Resorts', also: ['resort'] },
    needsStore: true,
    create: (env, r) => createHomeView(viewContext(env), { region: r.region, day: r.day, ...(r.date ? { date: r.date } : {}) }),
  }),
  def({
    name: 'outlook',
    path: '/outlook',
    nav: { label: 'Outlook' },
    needsStore: true,
    create: (env, r) => {
      const ctx = viewContext(env);
      return createLazyView(
        { className: 'outlook', title: 'Outlook: every resort, every day', loadingText: 'Loading the outlook…', errorText: 'The outlook could not load. Check your connection and reload.' },
        () => import('./views/outlook').then(({ createOutlookView }) => () => createOutlookView(ctx, { region: r.region, sort: r.sort, past: r.past })),
      );
    },
  }),
  def({
    name: 'trip',
    path: '/trip',
    nav: { label: 'Trip planner (beta)' },
    // The planner needs no forecast: without one it still shows what is reachable, just without scores.
    needsStore: false,
    create: (env) =>
      createLazyView(
        { className: 'trip', title: 'Trip planner (beta)', loadingText: 'Loading the trip planner…', errorText: 'The trip planner could not load. Check your connection and reload.', awaitReady: true },
        () => import('./views/trip').then(({ createTripView }) => () => createTripView({ store: env.store, ...(env.now ? { now: env.now } : {}) })),
      ),
  }),
  def({
    name: 'model',
    path: '/model',
    nav: { label: 'How it works' },
    // The description of the score needs no forecast either.
    needsStore: false,
    create: () =>
      createLazyView(
        { className: 'model prose', title: 'How the score works', loadingText: 'Loading the model description…', errorText: 'The model page could not load. Check your connection and reload.', awaitReady: true },
        () => import('./views/model').then(({ createModelView }) => () => createModelView()),
      ),
  }),
  def({
    name: 'about',
    path: '/about',
    nav: { label: 'About' },
    needsStore: true,
    create: () => createAboutView(),
  }),
  def({
    name: 'resort',
    path: '/resort/:id',
    needsStore: true,
    create: (env, r) => createResortView(viewContext(env), r.id, r.day, r.date ?? null),
  }),
  def({
    name: 'resorts',
    path: '/resorts',
    needsStore: true,
    create: (env, r) => {
      const ctx = viewContext(env);
      return createLazyView(
        { className: 'resorts-directory', title: 'Resorts', loadingText: 'Loading the resort list…', errorText: 'The resort list could not load. Check your connection and reload.' },
        () => import('./views/resortsDirectory').then(({ createResortsView }) => () => createResortsView(ctx, { q: r.q })),
      );
    },
  }),
  def({
    name: 'more',
    path: '/more',
    needsStore: false,
    create: (env) =>
      createLazyView(
        { className: 'more', title: 'More', loadingText: 'Loading…', errorText: 'This page could not load. Check your connection and reload.' },
        () => import('./views/more').then(({ createMoreView }) => () => createMoreView(env)),
      ),
  }),
  def({
    name: 'compare',
    path: '/compare',
    needsStore: true,
    create: (env, r) => {
      const ctx = viewContext(env);
      return createLazyView(
        { className: 'compare', title: 'Compare resorts', loadingText: 'Loading the comparison…', errorText: 'The comparison could not load. Check your connection and reload.' },
        () => import('./views/compare').then(({ createCompareView }) => () => createCompareView(ctx, { ids: r.ids, day: r.day, ...(r.date ? { date: r.date } : {}) })),
      );
    },
  }),
  def({
    name: 'best',
    path: '/best',
    needsStore: true,
    create: (env, r) => {
      const ctx = viewContext(env);
      return createLazyView(
        { className: 'best-days', title: 'Best days for my dates', loadingText: 'Loading…', errorText: 'This page could not load. Check your connection and reload.' },
        () => import('./views/bestDays').then(({ createBestDaysView }) => () => createBestDaysView(ctx, { from: r.from, to: r.to, region: r.region })),
      );
    },
  }),
];

/** The table entry for a route name; undefined for a bare #fragment and for an unknown path. */
export function findRoute(name: RouteName): AnyRouteDef | undefined {
  return ROUTES.find((d) => d.name === name);
}

/** The entries that appear in the header navigation, in order. */
export function navRoutes(): AnyRouteDef[] {
  return ROUTES.filter((d) => d.nav !== undefined);
}

/** The hash link of a nav entry ('#/' for home). */
export function navHref(d: AnyRouteDef): string {
  return `#${d.path}`;
}

/** True when `route` should mark `d`'s nav entry as the current page. */
export function isCurrentNav(d: AnyRouteDef, route: Route): boolean {
  return route.name === d.name || (d.nav?.also as readonly string[] | undefined)?.includes(route.name) === true;
}

/** Builds the view for a route. The caller has checked `def.needsStore` against the store. */
export function createRouteView(d: AnyRouteDef, env: ShellContext, route: Route): View {
  // The table is keyed by route name, so `route` is the variant `d` expects.
  return (d.create as (env: ShellContext, route: Route) => View)(env, route);
}
