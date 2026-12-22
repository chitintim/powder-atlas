import { h, s } from './dom';

export interface TabBarItem {
  /** Matches the route name (`data-tab`), so the shell can mark the current one. */
  id: string;
  label: string;
  /** A hash link, e.g. '#/resorts'. */
  href: string;
  /** One of `TAB_ICONS` ('snow', 'mountain', 'trip', 'more'); anything else shows the label only. */
  icon?: string;
}

/** Icon drawings on a 24 x 24 grid, stroked in the text colour. Decorative: the label carries the name. */
export const TAB_ICONS: Readonly<Record<string, readonly string[]>> = {
  snow: ['M12 3v18', 'M4.2 7.5l15.6 9', 'M4.2 16.5l15.6-9'],
  mountain: ['M3 19l6-10 4 6 3-4 5 8z'],
  trip: ['M3 11.5l18-8-8 18-2-8z'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
};

function icon(name: string | undefined): SVGElement | null {
  const paths = name ? TAB_ICONS[name] : undefined;
  if (!paths) return null;
  return s(
    'svg',
    { class: 'tabbar-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    paths.map((d) => s('path', { d })),
  );
}

/**
 * The phone tab bar: a nav landmark of links, fixed to the bottom of the screen below 720 px (tabbar.css). Its label
 * differs from the header nav ("Main"), so the page has two distinct landmarks.
 */
export function createTabBar(items: readonly TabBarItem[]): HTMLElement {
  return h(
    'nav',
    { class: 'tabbar', 'aria-label': 'Main pages' },
    h(
      'ul',
      { class: 'tabbar-list' },
      items.map((i) => h('li', null, h('a', { class: 'tabbar-link', href: i.href, 'data-tab': i.id }, icon(i.icon), h('span', { class: 'tabbar-label' }, i.label)))),
    ),
  );
}

/** Marks one tab as the current page (aria-current) and clears the others. Pass null to clear all. */
export function markTab(bar: HTMLElement, id: string | null): void {
  bar.querySelectorAll<HTMLAnchorElement>('a[data-tab]').forEach((a) => {
    if (a.dataset.tab === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/** Hides the bar while a text field has focus (the on-screen keyboard would float it over the page). Returns the undo. */
export function hideTabBarWhileTyping(bar: HTMLElement, root: Document = document): () => void {
  // Only controls that bring up a keyboard or picker: a focused checkbox or slider keeps the bar.
  const NOT_TYPING = ['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color'];
  const typing = (t: EventTarget | null) => (t instanceof HTMLInputElement && !NOT_TYPING.includes(t.type)) || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
  const on = (ev: Event) => {
    if (typing(ev.target)) bar.classList.add('is-typing');
  };
  const off = () => bar.classList.remove('is-typing');
  root.addEventListener('focusin', on);
  root.addEventListener('focusout', off);
  return () => {
    root.removeEventListener('focusin', on);
    root.removeEventListener('focusout', off);
  };
}
