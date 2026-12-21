import type { IndexFile } from '../data/types';
import { buildHash } from '../lib/router';
import { h, nextId, setChildren } from './dom';

const MAX_RESULTS = 8;

/**
 * Typeahead over the resort index: type part of a name (English or local), pick a result, `onPick(id)` is called.
 * Stub: plain substring match, no keyboard list navigation, no folding of accents or kana. The owner replaces the
 * body (classes `search-*`) and keeps the signature. `focus()` puts the cursor in the field.
 */
export function createSearchBox(index: IndexFile, onPick: (id: string) => void): { el: HTMLElement; focus(): void } {
  const inputId = nextId('search');
  const input = h('input', { id: inputId, class: 'input search-input', type: 'search', autocomplete: 'off', placeholder: 'Find a resort' });
  const list = h('ul', { class: 'search-results', role: 'list', hidden: true });
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  function paint(): void {
    const q = input.value.trim().toLowerCase();
    const hits = q === '' ? [] : index.resorts.filter((r) => r.name.toLowerCase().includes(q) || (r.name_local ?? '').toLowerCase().includes(q)).slice(0, MAX_RESULTS);
    list.hidden = hits.length === 0;
    setChildren(
      list,
      hits.map((r) => h('li', null, h('a', { class: 'search-result', href: buildHash({ name: 'resort', id: r.id, day: null }), 'data-resort-id': r.id, onClick: (ev: Event) => { ev.preventDefault(); onPick(r.id); } }, r.name))),
    );
    setChildren(status, q === '' ? '' : `${hits.length} ${hits.length === 1 ? 'resort' : 'resorts'} found.`);
  }
  input.addEventListener('input', paint);
  const el = h('div', { class: 'search-box', role: 'search' }, h('label', { class: 'visually-hidden', for: inputId }, 'Find a resort'), input, list, status);
  return { el, focus: () => input.focus() };
}
