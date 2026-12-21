import { FOOTER_ATTRIBUTION, type AttributionLink } from './config/sources';
import { fmtInstant } from './lib/format';
import { parseHash, type OutlookSort, type Route } from './lib/router';
import { type Session, type Store } from './state';
import { clear, h } from './ui/dom';
import { createAboutView, REPO_URL } from './views/about';
import { createHomeView } from './views/home';
import { createResortView } from './views/resort';
import type { View, ViewContext } from './views/types';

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

/** The trip planner is a separate chunk (with its own CSS); it loads when #/trip opens. */
export function createLazyTripView(store: Store | null, now?: () => number): View {
  const holder = h('div', { class: 'trip' }, h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'Loading'), h('h1', { id: 'page-heading', tabindex: '-1' }, 'Trip planner (beta)')), h('p', { role: 'status' }, 'Loading the trip planner…'));
  let inner: View | null = null;
  let destroyed = false;
  const ready = import('./views/trip')
    .then(async ({ createTripView }) => {
      if (destroyed) return;
      inner = createTripView({ store, ...(now ? { now } : {}) });
      const hadFocus = holder.contains(document.activeElement) || document.activeElement === document.body;
      holder.replaceWith(inner.el);
      if (hadFocus) inner.el.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
      await inner.ready;
    })
    .catch(() => {
      if (destroyed) return;
      holder.replaceChildren(h('h1', { id: 'page-heading', tabindex: '-1' }, 'Trip planner (beta)'), h('p', { role: 'alert', class: 'error' }, 'The trip planner could not load. Check your connection and reload.'));
    });
  return { el: holder, title: 'Trip planner (beta)', ready, destroy: () => { destroyed = true; inner?.destroy?.(); } };
}

/** The model page is a separate chunk (with its own CSS); it loads when #/model opens. */
export function createLazyModelView(): View {
  const title = 'How the score works';
  const holder = h('div', { class: 'model prose' }, h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'Loading'), h('h1', { id: 'page-heading', tabindex: '-1' }, title)), h('p', { role: 'status' }, 'Loading the model description…'));
  let inner: View | null = null;
  let destroyed = false;
  const ready = import('./views/model')
    .then(async ({ createModelView }) => {
      if (destroyed) return;
      inner = createModelView();
      const hadFocus = holder.contains(document.activeElement) || document.activeElement === document.body;
      holder.replaceWith(inner.el);
      if (hadFocus) inner.el.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
      await inner.ready;
    })
    .catch(() => {
      if (destroyed) return;
      holder.replaceChildren(h('h1', { id: 'page-heading', tabindex: '-1' }, title), h('p', { role: 'alert', class: 'error' }, 'The model page could not load. Check your connection and reload.'));
    });
  return { el: holder, title, ready, destroy: () => { destroyed = true; inner?.destroy?.(); } };
}

/** The outlook grid is a separate chunk (with its own CSS); it loads when #/outlook opens. */
export function createLazyOutlookView(ctx: ViewContext, initial: { region: string | null; sort: OutlookSort | null; past: boolean | null }): View {
  const holder = h('div', { class: 'outlook' }, h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'Loading'), h('h1', { id: 'page-heading', tabindex: '-1' }, 'Outlook: every resort, every day')), h('p', { role: 'status' }, 'Loading the outlook…'));
  let inner: View | null = null;
  let destroyed = false;
  const ready = import('./views/outlook')
    .then(({ createOutlookView }) => {
      if (destroyed) return;
      inner = createOutlookView(ctx, initial);
      const hadFocus = holder.contains(document.activeElement) || document.activeElement === document.body;
      holder.replaceWith(inner.el);
      if (hadFocus) inner.el.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
    })
    .catch(() => {
      if (destroyed) return;
      holder.replaceChildren(h('h1', { id: 'page-heading', tabindex: '-1' }, 'Outlook: every resort, every day'), h('p', { role: 'alert', class: 'error' }, 'The outlook could not load. Check your connection and reload.'));
    });
  return { el: holder, title: 'Outlook: every resort, every day', ready, destroy: () => { destroyed = true; inner?.destroy?.(); } };
}

export function createApp(root: HTMLElement, store: Store | null, loadError: string | null = null, options: AppOptions = {}): App {
  const session: Session = { day: 0, region: null };
  let current: View | null = null;

  const main = h('main', { id: 'main', class: 'main container' });
  const nav = h(
    'nav',
    { class: 'site-nav', 'aria-label': 'Main' },
    h('a', { href: '#/', 'data-nav': 'home' }, 'Resorts'),
    h('a', { href: '#/outlook', 'data-nav': 'outlook' }, 'Outlook'),
    h('a', { href: '#/trip', 'data-nav': 'trip' }, 'Trip planner (beta)'),
    h('a', { href: '#/model', 'data-nav': 'model' }, 'How it works'),
    h('a', { href: '#/about', 'data-nav': 'about' }, 'About'),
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
      const on = (route.name === 'about' && a.dataset.nav === 'about') || (route.name === 'trip' && a.dataset.nav === 'trip') || (route.name === 'model' && a.dataset.nav === 'model') || (route.name === 'outlook' && a.dataset.nav === 'outlook') || ((route.name === 'home' || route.name === 'resort') && a.dataset.nav === 'home');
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
    let view: View;
    if (route.name === 'trip') {
      // The planner needs no forecast: without one it still shows what is reachable, just without scores.
      view = createLazyTripView(store, options.now);
    } else if (route.name === 'model') {
      // The description of the score needs no forecast either.
      view = createLazyModelView();
    } else if (!store && options.noData) {
      view = renderNoDataView();
    } else if (loadError || !store) {
      view = renderErrorView(loadError ?? 'No data could be loaded.');
    } else if (route.name === 'home') {
      view = createHomeView({ store, session, replaceHash, ...(options.now ? { now: options.now } : {}) }, { region: route.region, day: route.day });
    } else if (route.name === 'outlook') {
      view = createLazyOutlookView({ store, session, replaceHash, ...(options.now ? { now: options.now } : {}) }, { region: route.region, sort: route.sort, past: route.past });
    } else if (route.name === 'resort') {
      view = createResortView({ store, session, replaceHash, ...(options.now ? { now: options.now } : {}) }, route.id, route.day);
    } else if (route.name === 'about') {
      view = createAboutView();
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
