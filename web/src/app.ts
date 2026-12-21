import { FOOTER_ATTRIBUTION, type AttributionLink } from './config/sources';
import { fmtInstant } from './lib/format';
import { parseHash, type Route } from './lib/router';
import { createRouteView, findRoute, isCurrentNav, navHref, navRoutes } from './routes';
import { type Session, type Store } from './state';
import { clear, h } from './ui/dom';
import { REPO_URL } from './views/about';
import type { ShellContext, View } from './views/types';

export const DISCLAIMER =
  'Mountain conditions change fast. This is a model, not a guarantee. Avalanche information here is context only — always read the official bulletin.';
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
  return items.flatMap((l, i) => [i > 0 ? ', ' : '', h('a', { href: l.href, rel: 'noopener', target: '_blank' }, l.label)]);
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

export function renderErrorView(message: string): View {
  return {
    el: h('div', { class: 'prose' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Something went wrong'), h('p', { role: 'alert' }, message)),
    title: 'Error',
  };
}

export function createApp(root: HTMLElement, store: Store | null, loadError: string | null = null, options: AppOptions = {}): App {
  const session: Session = { day: 0, region: null };
  let current: View | null = null;

  const main = h('main', { id: 'main', class: 'main container' });
  // The entries come from the route table (routes.ts), in table order.
  const nav = h(
    'nav',
    { class: 'site-nav', 'aria-label': 'Main' },
    navRoutes().map((d) => h('a', { href: navHref(d), 'data-nav': d.name }, d.nav?.label)),
  );
  const header = h(
    'header',
    { class: 'site-header' },
    h('div', { class: 'header-in container' }, h('a', { class: 'brand', href: '#/' }, SITE_NAME), nav),
  );
  const banner = store?.sample && SAMPLE_BANNER ? h('p', { class: 'sample-banner', role: 'note' }, SAMPLE_BANNER) : null;
  const footer = h(
    'footer',
    { class: 'site-footer' },
    h(
      'div',
      { class: 'container' },
      h('p', { class: 'disclaimer' }, DISCLAIMER),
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
  root.append(skip, header, ...(banner ? [banner] : []), main, footer);

  function focusAnchor(id: string): void {
    const target = id === 'main' ? main : document.getElementById(id);
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
    target.scrollIntoView?.({ block: 'start' });
  }

  function replaceHash(hash: string): void {
    // No hashchange event: the view updates itself.
    history.replaceState(null, '', hash);
  }

  function mark(route: Route): void {
    nav.querySelectorAll('a').forEach((a) => {
      const d = findRoute(a.dataset.nav as Route['name']);
      const on = d !== undefined && isCurrentNav(d, route);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function render(): void {
    const route = parseHash(location.hash);
    if (route.name === 'anchor') {
      // A bare #fragment is an in-page link, not a page: keep the current view.
      focusAnchor(route.id);
      return;
    }
    current?.destroy?.();
    current = null;
    mark(route);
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
      view = { el: h('div', { class: 'prose' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Page not found'), h('p', null, h('a', { href: '#/' }, 'Back to all resorts'))), title: 'Not found' };
    }
    current = view;
    clear(main);
    main.append(view.el);
    document.title = view.title === SITE_NAME ? SITE_NAME : `${view.title} — ${SITE_NAME}`;
    // Move focus to the page heading so screen-reader and keyboard users land on the new page.
    const heading = main.querySelector<HTMLElement>('#page-heading');
    heading?.focus({ preventScroll: true });
    window.scrollTo?.(0, 0);
  }

  return {
    render,
    destroy() {
      current?.destroy?.();
      current = null;
    },
  };
}
