import { h } from '../ui/dom';
import type { ShellContext, View } from './types';

/** `#/more`: the geeky stuff, About, Safety, Sources and the settings. Works without a forecast. Placeholder. */
export function createMoreView(ctx: ShellContext): View {
  const el = h(
    'div',
    { class: 'more', 'data-has-data': String(ctx.store !== null) },
    h('div', { class: 'page-head' }, h('h1', { id: 'page-heading', tabindex: '-1' }, 'More'), h('p', { class: 'lede' }, 'Settings and the small print will live here. This page is being built.')),
  );
  return { el, title: 'More' };
}
