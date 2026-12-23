import { FOOTER_ATTRIBUTION, type AttributionLink } from './config/sources';
import { todayOf, todaysOf } from './lib/days';
import { fmtInstant } from './lib/format';
import { MY_RESORTS_ID } from './lib/regions';
import { getPrefs, PREFS_KEY, reloadPrefs } from './lib/prefs';
import { buildHash, parseHash, type Route } from './lib/router';
import { dateFromOffset } from './lib/shareDate';
import { createRouteView, findRoute, isCurrentNav, navHref, navRoutes } from './routes';
import { type Session, type Store } from './state';
import { clear, h } from './ui/dom';
import { loadFailed } from './ui/noData';
import { createSearchBox } from './ui/searchBox';
import { createTabBar, hideTabBarWhileTyping, markTab } from './ui/tabBar';
import { REPO_URL } from './config/sources';
import type { ShellContext, View } from './views/types';

/** The one line every page ends with. The full notice lives in the avalanche section and on About. */
export const DISCLAIMER =
  'Mountain conditions change fast. This is a model, not a guarantee. Avalanche information is context only: always read the official bulletin. No bulletin is not a sign of safety.';
/** Development only: in a production build this is an empty string and the bundler drops the text. */
export const SAMPLE_BANNER = import.meta.env.DEV ? 'Sample data for development — not a forecast' : '';
export const SITE_NAME = 'powder-atlas';

export interface AppOptions {
  /** The data folder has not been published: show the calm "no forecast yet" state instead of an error. */
  noData?: boolean;
  /** Clock for data-age notices; tests replace it. */
  now?: () => number;
}

export interface App {
  /** Render the route for the current location.hash. */
  render(): void;
  destroy(): void;
}

function links(items: readonly AttributionLink[]): (HTMLElement | string)[] {
  return items.flatMap((l, i) => [i > 0 ? ', ' : '', h('a', { href: l.href, rel: 'noopener', target: '_blank' }, l.label, h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'))]);
}

export const NO_DATA_HEADING = 'No forecast data has been published yet';

export function renderNoDataView(): View {
  return {
    el: h(
      'div',
      { class: 'prose' },
      h('h1', { id: 'page-heading', tabindex: '-1' }, NO_DATA_HEADING),
      h('p', { role: 'status' }, 'powder-atlas is a free website that scores the powder snow at ski resorts by elevation and slope direction, from weather-model data. The first forecast has not been published here yet, so there is nothing to show. Please check back later.'),
      h('p', null, 'The code and the data notes are open: ', h('a', { href: REPO_URL, rel: 'noopener', target: '_blank' }, REPO_URL), '.'),
    ),
    title: 'No forecast yet',
  };
}

/** Nothing could be loaded, so trying again means loading the page again; the new page puts focus on its heading. */
export function renderErrorView(message: string, retry: () => void = () => location.reload()): View {
  return {
    el: h('div', { class: 'prose' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Something went wrong'), loadFailed(message, retry), h('p', null, 'Check your connection. If it still fails, please come back later.')),
    title: 'Error',
  };
}

export function createApp(root: HTMLElement, store: Store | null, loadError: string | null = null, options: AppOptions = {}): App {
  // The region filter the visitor used last time, when it still names a region in the data.
  const remembered = getPrefs().lastRegion;
  const session: Session = { day: 0, region: remembered !== null && (remembered === MY_RESORTS_ID || store?.index.resorts.some((r) => r.region === remembered)) ? remembered : null };
  let current: View | null = null;

  const main = h('main', { id: 'main', class: 'main container' });
  // The entries come from the route table (routes.ts), in table order: the same four in the header and the tab bar.
  const nav = h(
    'nav',
    { class: 'site-nav', 'aria-label': 'Main' },
    navRoutes().map((d) => h('a', { href: navHref(d), 'data-nav': d.name }, d.nav?.label)),
  );
  const tabBar = createTabBar(navRoutes().map((d) => ({ id: d.name, label: d.nav?.label ?? d.name, href: navHref(d), ...(d.nav?.icon ? { icon: d.nav.icon } : {}) })));
  const search = store
    ? createSearchBox(store.index, (id) => {
        // A later day chosen on this page goes into the link as a date, counted from that resort's own today.
        // A past day is not carried over: the next resort opens on its today.
        const resort = store.index.resorts.find((r) => r.id === id);
        const today = session.day > 0 && resort ? todayOf(resort.outlook) : null;
        const date = today ? dateFromOffset(session.day, today) : null;
        location.hash = buildHash({ name: 'resort', id, day: null, ...(date ? { date } : {}) });
        (document.activeElement as HTMLElement | null)?.blur?.();
      })
    : null;
  const header = h(
    'header',
    { class: 'site-header' },
    h('div', { class: 'header-in container' }, h('a', { class: 'brand', href: '#/' }, SITE_NAME), nav, search ? h('div', { class: 'shell-search' }, search.el) : null),
  );
  const banner = store?.sample && SAMPLE_BANNER ? h('p', { class: 'sample-banner', role: 'note' }, SAMPLE_BANNER) : null;
  const footer = h(
    'footer',
    { class: 'site-footer' },
    h(
      'div',
      { class: 'container' },
      h('p', { class: 'shell-safety' }, DISCLAIMER, ' ', h('a', { href: '#/about?s=avalanche' }, 'Avalanche information')),
      h(
        'ul',
        { class: 'attrib' },
        h('li', null, 'Basemap: ', links(FOOTER_ATTRIBUTION.basemap)),
        h('li', null, 'Terrain: ', links(FOOTER_ATTRIBUTION.terrain)),
        h('li', null, 'Weather: ', links(FOOTER_ATTRIBUTION.weather), ' (CC BY 4.0)'),
        h('li', null, 'Map data: ', links(FOOTER_ATTRIBUTION.osm)),
        h('li', null, 'Runs and lifts: ', links(FOOTER_ATTRIBUTION.runs)),
      ),
      h('p', { id: 'generated-at' }, store ? `Data generated ${fmtInstant(store.index.generated_at)}${store.sample ? ' (sample)' : ''}.` : 'No data loaded.'),
    ),
  );
  const skip = h('a', { class: 'skip-link', href: '#main' }, 'Skip to main content');
  // Hash routing owns the address bar, so the skip link moves focus itself instead of changing the hash.
  skip.addEventListener('click', (ev) => {
    ev.preventDefault();
    focusAnchor('main');
  });
  clear(root);
  root.append(skip, header, ...(banner ? [banner] : []), main, footer, h('div', { class: 'tabbar-spacer', 'aria-hidden': 'true' }), tabBar);
  const unhideTabBar = hideTabBarWhileTyping(tabBar);
  // "/" jumps to the search box, as long as the visitor is not typing somewhere else.
  const onSlash = (ev: KeyboardEvent) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || !search) return;
    const t = ev.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable)) return;
    ev.preventDefault();
    search.focus();
  };
  document.addEventListener('keydown', onSlash);
  // Another tab changed the settings or stars: read them again, so this tab does not write over them.
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === PREFS_KEY || ev.key === null) reloadPrefs();
  };
  window.addEventListener('storage', onStorage);
  // A tab left open over midnight: when it is looked at again and the date has moved on, draw the page afresh.
  const onVisible = () => {
    if (document.visibilityState !== 'visible' || !store?.refreshToday) return;
    // Any time zone passing midnight counts, not only the date most resorts share.
    const todays = () => todaysOf(store.index.resorts.map((r) => r.outlook)).join();
    const before = todays();
    store.refreshToday();
    if (todays() !== before) render();
  };
  document.addEventListener('visibilitychange', onVisible);
  // Scroll memory: each history entry remembers where the visitor was, so Back returns to the same place in a list.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const positions = new Map<number, number>();
  let entry = 0;
  let entries = 0;

  /** Marks the current history entry and returns the scroll position it was left at (0 for a new one). */
  function enterHistoryEntry(): number {
    if (current) positions.set(entry, window.scrollY);
    const known = (history.state as { pa?: number } | null)?.pa;
    if (typeof known === 'number') {
      entry = known;
      entries = Math.max(entries, known);
      return positions.get(known) ?? 0;
    }
    entry = ++entries;
    history.replaceState({ pa: entry }, '', location.href);
    return 0;
  }

  function focusAnchor(id: string): void {
    const target = id === 'main' ? main : document.getElementById(id);
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
    target.scrollIntoView?.({ block: 'start' });
  }

  function replaceHash(hash: string): void {
    // No hashchange event: the view updates itself.
    history.replaceState(history.state, '', hash);
  }

  function mark(route: Route): void {
    nav.querySelectorAll('a').forEach((a) => {
      const d = findRoute(a.dataset.nav as Route['name']);
      const on = d !== undefined && isCurrentNav(d, route);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const here = navRoutes().find((d) => isCurrentNav(d, route));
    markTab(tabBar, here?.name ?? null);
  }

  function render(): void {
    const route = parseHash(location.hash);
    if (route.name === 'anchor') {
      // A bare #fragment is an in-page link, not a page: keep the current view.
      focusAnchor(route.id);
      return;
    }
    const restore = enterHistoryEntry();
    current?.destroy?.();
    current = null;
    mark(route);
    store?.refreshToday?.();
    // The chosen day lives in the address alone: a link without `date` or `day` means today, never the day looked at before.
    session.day = 'day' in route && route.day !== null ? route.day : 0;
    const env: ShellContext = { store, session, replaceHash, ...(options.now ? { now: options.now } : {}) };
    const def = findRoute(route.name);
    let view: View;
    if (def && !def.needsStore) {
      view = createRouteView(def, env, route);
    } else if (!store && options.noData) {
      view = renderNoDataView();
    } else if (loadError || !store) {
      view = renderErrorView(loadError ?? 'No data could be loaded.');
    } else if (def) {
      view = createRouteView(def, env, route);
    } else {
      view = { el: h('div', { class: 'prose' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Page not found'), h('p', null, h('a', { class: 'stand-alone', href: '#/' }, 'Go to Best snow'))), title: 'Not found' };
    }
    current = view;
    clear(main);
    main.append(view.el);
    document.title = view.title === SITE_NAME ? SITE_NAME : `${view.title} — ${SITE_NAME}`;
    // Move focus to the page heading so screen-reader and keyboard users land on the new page.
    const heading = main.querySelector<HTMLElement>('#page-heading');
    heading?.focus({ preventScroll: true });
    window.scrollTo?.(0, 0);
    if (restore > 0) {
      const back = () => {
        if (current === view) window.scrollTo?.(0, restore);
      };
      // A page that is still loading is too short to scroll: wait for its content.
      if (view.ready) void view.ready.then(back);
      else back();
    }
  }

  return {
    render,
    destroy() {
      current?.destroy?.();
      current = null;
      unhideTabBar();
      document.removeEventListener('keydown', onSlash);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
