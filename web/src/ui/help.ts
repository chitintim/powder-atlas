import { glossaryEntry } from '../lib/glossary';
import { subscribe } from '../lib/prefs';
import { localiseText } from '../lib/units';
import { h, nextId } from './dom';
import '../styles/help.css';

/**
 * Inline help for a term: a real button that opens a short explanation under the word
 * (tap, Enter or Space; Escape, a tap elsewhere or the button again closes it and focus stays on the button).
 * `label` replaces the glossary's label on the page. A term without an entry renders as plain text.
 * Never hover-only, so it works on touch. Amounts in the glossary are written in metric and shown in the chosen units.
 */
export function helpTerm(termId: string, label?: string): HTMLElement {
  const entry = glossaryEntry(termId);
  const text = label ?? entry?.label ?? termId;
  if (!entry) return h('span', { class: 'help-term help-term-plain' }, text);
  const id = nextId('help');
  const pop = h('span', { class: 'help-pop', id, role: 'note', hidden: true });
  const paint = () => {
    pop.textContent = localiseText(entry.text);
  };
  paint();
  let unwatch: (() => void) | undefined;
  const btn = h('button', { type: 'button', class: 'help-btn', 'aria-expanded': 'false', 'aria-controls': id, 'data-term': termId }, text);
  // A lone word ("Confident") gives no hint that it opens anything; a question already does.
  if (!text.endsWith('?')) btn.setAttribute('aria-label', `${text}. What does this mean?`);
  const wrap = h('span', { class: 'help-term' }, btn, pop);
  const outside = (ev: Event): void => {
    if (!wrap.contains(ev.target as Node)) set(false);
  };
  function set(open: boolean): void {
    btn.setAttribute('aria-expanded', String(open));
    pop.hidden = !open;
    // The units may have changed since the term was built, or change while it is open.
    paint();
    unwatch?.();
    unwatch = open ? subscribe(paint) : undefined;
    // Only listen while open, so a page with many terms does not carry many listeners.
    document[open ? 'addEventListener' : 'removeEventListener']('click', outside, true);
  }
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  wrap.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
      ev.stopPropagation();
      set(false);
      btn.focus();
    }
  });
  return wrap;
}
