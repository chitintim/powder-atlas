import { h } from '../ui/dom';
import type { View } from './types';

export interface LazySpec {
  /** Class of the placeholder (and of the real view's root, so the page does not jump). */
  className: string;
  /** The page title and heading: the same as the real view's, so the document title is right from the start. */
  title: string;
  loadingText: string;
  errorText: string;
  /** Wait for the real view's own `ready` before this view's `ready` resolves (the trip planner and model page do). */
  awaitReady?: boolean;
}

/**
 * A view whose code is a separate chunk: shows the heading and a status line at once, swaps in the real view when its
 * chunk has loaded (keeping focus on the heading if it had it) and shows an alert when the chunk cannot load.
 * `load` resolves to a function that builds the view; it is called only if the visitor is still on the page.
 */
export function createLazyView(spec: LazySpec, load: () => Promise<() => View>): View {
  const holder = h('div', { class: spec.className }, h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'Loading'), h('h1', { id: 'page-heading', tabindex: '-1' }, spec.title)), h('p', { role: 'status' }, spec.loadingText));
  let inner: View | null = null;
  let destroyed = false;
  const ready = load()
    .then(async (build) => {
      if (destroyed) return;
      inner = build();
      const hadFocus = holder.contains(document.activeElement) || document.activeElement === document.body;
      holder.replaceWith(inner.el);
      if (hadFocus) inner.el.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
      if (spec.awaitReady) await inner.ready;
    })
    .catch(() => {
      if (destroyed) return;
      holder.replaceChildren(h('h1', { id: 'page-heading', tabindex: '-1' }, spec.title), h('p', { role: 'alert', class: 'error' }, spec.errorText));
    });
  return {
    el: holder,
    title: spec.title,
    ready,
    destroy: () => {
      destroyed = true;
      inner?.destroy?.();
    },
  };
}
