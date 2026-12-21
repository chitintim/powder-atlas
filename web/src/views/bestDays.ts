import { h } from '../ui/dom';
import type { View, ViewContext } from './types';

/** `#/best?from=&to=&region=`: pick your dates, get the best resort-days. Placeholder. */
export function createBestDaysView(ctx: ViewContext, initial: { from: string | null; to: string | null; region: string | null }): View {
  const el = h(
    'div',
    { class: 'best-days', 'data-from': initial.from ?? '', 'data-to': initial.to ?? '', 'data-region': initial.region ?? '', 'data-resort-count': String(ctx.store.index.resorts.length) },
    h('div', { class: 'page-head' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Best days for my dates'), h('p', { class: 'lede' }, 'Choose your dates and we will rank the resort-days. This page is being built.')),
  );
  return { el, title: 'Best days for my dates' };
}
