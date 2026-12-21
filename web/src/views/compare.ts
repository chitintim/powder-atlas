import { h } from '../ui/dom';
import type { View, ViewContext } from './types';

/** `#/compare?r=a,b,c`: two to four resorts side by side for one day. `date` wins over `day` when both are set. Placeholder. */
export function createCompareView(ctx: ViewContext, initial: { ids: string[]; day: number | null; date?: string | null }): View {
  const el = h(
    'div',
    { class: 'compare', 'data-ids': initial.ids.join(','), 'data-day': initial.day === null ? '' : String(initial.day), 'data-date': initial.date ?? '', 'data-resort-count': String(ctx.store.index.resorts.length) },
    h('div', { class: 'page-head' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Compare resorts'), h('p', { class: 'lede' }, 'Pick two to four resorts and see them side by side. This page is being built.')),
  );
  return { el, title: 'Compare resorts' };
}
