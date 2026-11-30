import { h } from './dom';

/** An in-page link that moves focus to its target. The address bar is left alone: hash routing owns it. */
export function jumpLink(targetId: string, text: string, className?: string): HTMLAnchorElement {
  return h('a', {
    href: `#${targetId}`,
    class: className ?? null,
    onClick: (ev: Event) => {
      ev.preventDefault();
      const t = document.getElementById(targetId);
      if (!t) return;
      if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');
      t.focus();
      t.scrollIntoView?.({ block: 'start' });
    },
  }, text);
}
