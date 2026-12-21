import { h } from './dom';

export interface TabBarItem {
  /** Matches the route name (`data-tab`), so the shell can mark the current one. */
  id: string;
  label: string;
  /** A hash link, e.g. '#/resorts'. */
  href: string;
}

/**
 * The phone tab bar: a nav landmark of links. Its label differs from the header nav ("Main"), so the page has two
 * distinct landmarks. Stub: the shell owner adds icons, the safe-area padding and the styling (classes `tabbar*`).
 */
export function createTabBar(items: readonly TabBarItem[]): HTMLElement {
  return h(
    'nav',
    { class: 'tabbar', 'aria-label': 'Sections' },
    h('ul', { class: 'tabbar-list' }, items.map((i) => h('li', null, h('a', { class: 'tabbar-link', href: i.href, 'data-tab': i.id }, i.label)))),
  );
}

/** Marks one tab as the current page (aria-current) and clears the others. Pass null to clear all. */
export function markTab(bar: HTMLElement, id: string | null): void {
  bar.querySelectorAll<HTMLAnchorElement>('a[data-tab]').forEach((a) => {
    if (a.dataset.tab === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
