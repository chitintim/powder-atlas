import { h } from '../ui/dom';
import { loadFailed } from '../ui/noData';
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
  /** Used when trying again has failed too; a browser can keep a failed chunk until the page is reloaded. */
  reload?: () => void;
}

/**
 * A view whose code is a separate chunk: shows the heading and a status line at once, swaps in the real view when its
 * chunk has loaded (keeping focus on the heading if it had it) and shows an alert with "Try again" when the chunk
 * cannot load: the first press asks for the chunk again, the next reloads the page.
 * `load` resolves to a function that builds the view; it is called only if the visitor is still on the page.
 */
export function createLazyView(spec: LazySpec, load: () => Promise<() => View>): View {
  const heading = () => h('h1', { id: 'page-heading', tabindex: '-1' }, spec.title);
  const loading = () => [h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'Loading'), heading()), h('p', { role: 'status' }, spec.loadingText)];
  const holder = h('div', { class: spec.className }, loading());
  let inner: View | null = null;
  let destroyed = false;
  let failures = 0;
  const focusIn = () => holder.contains(document.activeElement) || document.activeElement === document.body;
  const focusOn = (selector: string) => holder.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });

  function retry(): void {
    if (failures > 1) {
      (spec.reload ?? (() => location.reload()))();
      return;
    }
    holder.replaceChildren(...loading());
    focusOn('#page-heading');
    void attempt();
  }

  function attempt(): Promise<void> {
    return load()
      .then(async (build) => {
        if (destroyed) return;
        inner = build();
        const hadFocus = focusIn();
        holder.replaceWith(inner.el);
        if (hadFocus) inner.el.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
        if (spec.awaitReady) await inner.ready;
      })
      .catch(() => {
        if (destroyed) return;
        failures += 1;
        const hadFocus = holder.contains(document.activeElement);
        holder.replaceChildren(heading(), loadFailed(spec.errorText, retry));
        // After a press the visitor is waiting on this answer: put them on the button.
        if (hadFocus) focusOn(failures > 1 ? '.load-retry' : '#page-heading');
      });
  }

  const ready = attempt();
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
