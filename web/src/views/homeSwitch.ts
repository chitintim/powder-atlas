import { h } from '../ui/dom';

export type HomeViewId = 'list' | 'week' | 'map';

export interface ViewSwitchOptions {
  current: HomeViewId;
  /** Where "Week ahead" goes. */
  weekHref: string;
  /** Where "List" goes when it is a link (the Week-ahead page). Omit when List is a button (the home page). */
  listHref?: string;
  /** Press handlers for the buttons on the home page. */
  onList?: () => void;
  onMap?: () => void;
  /** Leave the Map item out (Week ahead has no map). */
  noMap?: boolean;
}

export interface ViewSwitch {
  el: HTMLElement;
  /** Move the "current" mark between List and Map. */
  set(view: HomeViewId): void;
}

/**
 * The List | Week ahead | Map switch under the home heading. List and Map are buttons on the home page (they swap
 * what is shown there); Week ahead is always a link to `#/outlook`. The current item carries `aria-current="true"`
 * (links) or `aria-pressed` (buttons), and the labels are always words.
 */
export function createViewSwitch(opts: ViewSwitchOptions): ViewSwitch {
  const items: { id: HomeViewId; el: HTMLElement }[] = [];
  const add = (id: HomeViewId, label: string, el: HTMLElement): void => {
    el.classList.add('home-switch-item');
    el.dataset.view = id;
    el.append(label);
    items.push({ id, el });
  };
  if (opts.listHref) add('list', 'List', h('a', { href: opts.listHref }));
  else add('list', 'List', h('button', { type: 'button', onClick: () => opts.onList?.() }));
  add('week', 'Week ahead', h('a', { href: opts.weekHref }));
  if (!opts.noMap) add('map', 'Map', h('button', { type: 'button', class: 'home-switch-map', onClick: () => opts.onMap?.() }));

  function paint(view: HomeViewId): void {
    for (const { id, el } of items) {
      const on = id === view;
      el.classList.toggle('is-current', on);
      if (el instanceof HTMLButtonElement) el.setAttribute('aria-pressed', String(on));
      else if (on) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    }
  }
  paint(opts.current);
  return { el: h('div', { class: 'home-switch', role: 'group', 'aria-label': 'Ways to see the snow' }, items.map((i) => i.el)), set: paint };
}
