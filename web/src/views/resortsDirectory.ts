import { h } from '../ui/dom';
import type { View, ViewContext } from './types';

/** `#/resorts`: search box, My resorts first, then A to Z by region. Placeholder: the owner replaces the body. */
export function createResortsView(ctx: ViewContext, initial: { q: string | null }): View {
  const el = h(
    'div',
    { class: 'resorts-directory', 'data-resort-count': String(ctx.store.index.resorts.length), 'data-query': initial.q ?? '' },
    h('div', { class: 'page-head' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Resorts'), h('p', { class: 'lede' }, 'Every resort we cover, in one list. This page is being built.')),
  );
  return { el, title: 'Resorts' };
}
