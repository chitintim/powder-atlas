import type { IndexFile } from '../data/types';
import { regionLabel, readScore } from '../lib/classes';
import { outlookAt } from '../lib/days';
import { buildHash } from '../lib/router';
import { getPrefs } from '../lib/prefs';
import { searchResorts, type SearchHit } from '../lib/search';
import { scoreStep } from '../lib/scoreScale';
import '../styles/search.css';
import { h, nextId, setChildren } from './dom';
import { scoreChip } from './scoreChip';
import { freshBehind } from '../data/types';

const MAX_RESULTS = 8;

export interface SearchBoxOptions {
  placeholder?: string;
  /** Most results shown (default 8). */
  limit?: number;
  /** The field's accessible name (default "Find a resort"); give a second box on a page its own. */
  label?: string;
}

/**
 * Typeahead over the resort index: type part of a name (English, local or a well-known other name), a region or a
 * country; pick a result and `onPick(id)` is called. A combobox: the field owns the focus, Up and Down move through
 * the list (`aria-activedescendant`), Enter picks (the first result when none is chosen), Escape closes, then clears.
 * Results show the region and today's score. `focus()` puts the cursor in the field.
 */
export function createSearchBox(index: IndexFile, onPick: (id: string) => void, opts: SearchBoxOptions = {}): { el: HTMLElement; focus(): void } {
  const limit = opts.limit ?? MAX_RESULTS;
  const inputId = nextId('search');
  const listId = `${inputId}-list`;
  const input = h('input', {
    id: inputId,
    class: 'input search-input',
    type: 'search',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
    placeholder: opts.placeholder ?? 'Find a resort',
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': 'false',
    'aria-controls': listId,
  });
  const list = h('ul', { id: listId, class: 'search-results', role: 'listbox', 'aria-label': 'Matching resorts', hidden: true });
  const empty = h('p', { class: 'search-empty', hidden: true });
  const clear = h('button', { type: 'button', class: 'search-clear', 'aria-label': 'Clear search', hidden: true }, '×');
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  let hits: SearchHit<IndexFile['resorts'][number]>[] = [];
  let active = -1;

  function optionId(i: number): string {
    return `${listId}-${i}`;
  }

  function setActive(i: number): void {
    active = i;
    list.querySelectorAll('[role=option]').forEach((o, n) => o.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', optionId(i));
      const opt = list.querySelectorAll<HTMLElement>('[role=option]')[i];
      if (opt && typeof opt.scrollIntoView === 'function') opt.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function close(): void {
    list.hidden = true;
    empty.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    setActive(-1);
  }

  function pick(id: string): void {
    input.value = '';
    clear.hidden = true;
    hits = [];
    close();
    setChildren(status, '');
    onPick(id);
  }

  function paint(): void {
    const q = input.value.trim();
    clear.hidden = input.value === '';
    hits = searchResorts(index.resorts, q, { limit, favourites: getPrefs().favourites });
    setChildren(
      list,
      hits.map(({ resort }, i) => {
        const day = outlookAt(resort.outlook, 0);
        const step = day ? scoreStep(day.best_score) : null;
        const reading = day && step ? readScore(day.class, step.label, freshBehind(day)) : null;
        const today = !day ? 'no data today' : reading?.kind === 'unknown' ? 'no score today' : `today ${Math.round(day.best_score)}, ${step?.label}`;
        // The option is the link (so "open in a new tab" works); its list item is presentational.
        return h(
          'li',
          { role: 'presentation' },
          h(
            'a',
            { id: optionId(i), role: 'option', class: 'search-result', href: buildHash({ name: 'resort', id: resort.id, day: null }), tabindex: '-1', 'aria-selected': 'false', 'data-resort-id': resort.id },
            h('span', { class: 'search-text' }, h('span', { class: 'search-name' }, resort.name), h('span', { class: 'search-meta' }, `${regionLabel(resort.region)} · ${today}`)),
            // The score is already said in the line above.
            h('span', { 'aria-hidden': 'true' }, scoreChip(day && reading?.kind !== 'unknown' ? day.best_score : null)),
          ),
        );
      }),
    );
    const none = q !== '' && hits.length === 0;
    const open = hits.length > 0;
    list.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    setChildren(empty, none ? `No resort matches “${q}”.` : '');
    empty.hidden = !none;
    setActive(-1);
    setChildren(status, q === '' ? '' : none ? 'No resorts found.' : `${hits.length} ${hits.length === 1 ? 'resort' : 'resorts'} found.`);
  }

  input.addEventListener('input', paint);
  input.addEventListener('keydown', (ev) => {
    // Enter and the arrows belong to the input method while text is being composed (Japanese names).
    if (ev.isComposing) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (hits.length === 0) return;
      ev.preventDefault();
      if (list.hidden) {
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
      }
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (step === 1 ? 0 : hits.length - 1) : (active + step + hits.length) % hits.length);
    } else if (ev.key === 'Enter') {
      const target = hits[active >= 0 ? active : 0];
      // A closed list is not picked from: Enter after Escape must not jump to a result nobody can see.
      if (!target || list.hidden) return;
      ev.preventDefault();
      pick(target.resort.id);
    } else if (ev.key === 'Escape') {
      if (!list.hidden || !empty.hidden) {
        ev.preventDefault();
        close();
      } else if (input.value !== '') {
        ev.preventDefault();
        input.value = '';
        paint();
      }
    }
  });
  input.addEventListener('focus', () => {
    if (hits.length > 0) {
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    paint();
    input.focus();
  });
  // Keep the focus in the field while a result is pressed, so the list is still there when the click lands.
  list.addEventListener('mousedown', (ev) => ev.preventDefault());
  list.addEventListener('click', (ev) => {
    // Cmd, Ctrl and Shift clicks keep the browser's own "open in a new tab or window".
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    const id = (ev.target as Element | null)?.closest<HTMLElement>('[data-resort-id]')?.dataset.resortId;
    if (!id) return;
    ev.preventDefault();
    pick(id);
  });
  const el = h(
    'div',
    { class: 'search-box', role: 'search', ...(opts.label ? { 'aria-label': opts.label } : {}) },
    h('label', { class: 'visually-hidden', for: inputId }, opts.label ?? 'Find a resort'),
    h('div', { class: 'search-field' }, input, clear),
    list,
    empty,
    status,
  );
  el.addEventListener('focusout', (ev) => {
    const next = (ev as FocusEvent).relatedTarget as Node | null;
    if (!next || !el.contains(next)) close();
  });
  return { el, focus: () => input.focus() };
}
