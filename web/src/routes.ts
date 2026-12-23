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
import { createHomeView } from './views/home';
import { createLazyView } from './views/lazyView';
import { ABOUT_TITLE, BEST_TITLE, COMPARE_TITLE, MODEL_TITLE, MORE_TITLE, OUTLOOK_TITLE, RESORTS_TITLE, TRIP_TITLE } from './views/titles';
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
    nav: { label: 'Best snow', icon: 'snow', also: ['outlook'] },
    needsStore: true,
    create: (env, r) => createHomeView(viewContext(env), r),
  }),
  def({
    name: 'resorts',
    path: '/resorts',
    nav: { label: 'Resorts', icon: 'mountain', also: ['resort'] },
    needsStore: true,
    create: (env, r) => {
      const ctx = viewContext(env);
      return createLazyView(
        { className: 'resorts-directory', title: RESORTS_TITLE, loadingText: 'Loading the resort list…', errorText: 'The resort list could not load. Check your connection.' },
        () => import('./views/resortsDirectory').then(({ createResortsView }) => () => createResortsView(ctx, { q: r.q })),
      );
    },
  }),
  def({
    name: 'outlook',
    path: '/outlook',
    needsStore: true,
    create: (env, r) => {
      const ctx = viewContext(env);
      return createLazyView(
        { className: 'outlook', title: OUTLOOK_TITLE, loadingText: 'Loading the week ahead…', errorText: 'The week ahead could not load. Check your connection.' },
        () => import('./views/outlook').then(({ createOutlookView }) => () => createOutlookView(ctx, { region: r.region, sort: r.sort, past: r.past, ...(r.date ? { date: r.date } : {}) })),
      );
    },
  }),
  def({
    name: 'trip',
    path: '/trip',
    nav: { label: 'Trips', icon: 'trip', also: ['compare', 'best'] },
    // The planner needs no forecast: without one it still shows what is reachable, just without scores.
    needsStore: false,
    create: (env, r) =>
      createLazyView(
        { className: 'trip', title: TRIP_TITLE, loadingText: 'Loading the trip planner…', errorText: 'The trip planner could not load. Check your connection.', awaitReady: true },
        () => import('./views/trip').then(({ createTripView }) => () => createTripView({ store: env.store, replaceHash: env.replaceHash, ...(r.query ? { initial: r.query } : {}), ...(env.now ? { now: env.now } : {}) })),
      ),
  }),
  def({
    name: 'model',
    path: '/model',
    // The description of the score needs no forecast either.
    needsStore: false,
    create: (_env, r) =>
      createLazyView(
        { className: 'model prose', title: MODEL_TITLE, loadingText: 'Loading the geeky stuff…', errorText: 'The geeky stuff could not load. Check your connection.', awaitReady: true },
        () => import('./views/model').then(({ createModelView }) => () => createModelView(r.section ? { section: r.section } : {})),
      ),
  }),
  def({
    name: 'about',
    path: '/about',
    needsStore: true,
    create: (_env, r) =>
      createLazyView(
        { className: 'about prose', title: ABOUT_TITLE, loadingText: 'Loading…', errorText: 'This page could not load. Check your connection.', awaitReady: true },
        () => import('./views/about').then(({ createAboutView }) => () => createAboutView(r.section ? { section: r.section } : {})),
      ),
  }),
  def({
    name: 'resort',
    path: '/resort/:id',
    needsStore: true,
    // A separate chunk: the resort page is the largest view, and most visits start on a list.
    create: (env, r) => {
      const ctx = viewContext(env);
      const name = ctx.store.index.resorts.find((x) => x.id === r.id)?.name ?? 'Resort not found';
      return createLazyView(
        { className: 'resort', title: name, loadingText: 'Loading the resort…', errorText: 'This resort could not load. Check your connection.', awaitReady: true },
        () => import('./views/resort').then(({ createResortView }) => () => createResortView(ctx, r.id, r.day, r.date ?? null)),
      );
    },
  }),
  def({
    name: 'more',
    path: '/more',
    nav: { label: 'More', icon: 'more', also: ['model', 'about'] },
    needsStore: false,
    create: (env) =>
      createLazyView(
        { className: 'more', title: MORE_TITLE, loadingText: 'Loading…', errorText: 'This page could not load. Check your connection.' },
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
        { className: 'compare', title: COMPARE_TITLE, loadingText: 'Loading the comparison…', errorText: 'The comparison could not load. Check your connection.' },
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
        { className: 'best-days', title: BEST_TITLE, loadingText: 'Loading…', errorText: 'This page could not load. Check your connection.' },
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
