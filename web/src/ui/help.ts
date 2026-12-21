import { glossaryEntry } from '../lib/glossary';
import { h, nextId } from './dom';

/**
 * Inline help for a term: a button that opens a short explanation under the word (tap, Enter or Space; Escape closes).
 * `label` replaces the glossary's label on the page. A term without an entry renders as plain text.
 * Stub: owners restyle it (classes `help-*`) and may move the popover.
 */
export function helpTerm(termId: string, label?: string): HTMLElement {
  const entry = glossaryEntry(termId);
  const text = label ?? entry?.label ?? termId;
  if (!entry) return h('span', { class: 'help-term help-term-plain' }, text);
  const id = nextId('help');
  const pop = h('span', { class: 'help-pop', id, role: 'note', hidden: true }, entry.text);
  const btn = h('button', { type: 'button', class: 'help-btn', 'aria-expanded': 'false', 'aria-controls': id, 'data-term': termId }, text);
  const set = (open: boolean) => {
    btn.setAttribute('aria-expanded', String(open));
    pop.hidden = !open;
  };
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  const wrap = h('span', { class: 'help-term' }, btn, pop);
  wrap.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
      ev.stopPropagation();
      set(false);
      btn.focus();
    }
  });
  return wrap;
}
