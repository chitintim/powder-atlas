/**
 * The departure-city combobox: type a city, country or airport code, or open it for the grouped list. The field keeps
 * the focus; Up, Down, Home and End move through the list, Enter picks, Escape puts the chosen city back.
 */
import type { OriginChoiceGroup } from '../lib/trip/origins';
import { countryName, pickerSections } from '../lib/trip/picker';
import type { OriginInfo } from '../lib/trip/types';
import { h, nextId, setChildren } from '../ui/dom';

export interface OriginPicker {
  input: HTMLInputElement;
  /** The wrapper holding the field, the list and the spoken count. */
  el: HTMLElement;
  /** Shows the chosen city in the field. */
  setValue(id: string): void;
}

const codes = (o: OriginInfo): string => (o.kind === 'air' ? o.airports.join(' ') : 'already there');

export function createOriginPicker(groups: readonly OriginChoiceGroup[], onPick: (id: string) => void): OriginPicker {
  const listId = `${nextId('trip-city')}-list`;
  const input = h('input', { class: 'input trip-city', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId });
  const list = h('div', { id: listId, class: 'trip-city-list', role: 'listbox', 'aria-label': 'Departure cities', hidden: true });
  const count = h('p', { class: 'trip-city-count', role: 'status' });
  const all = groups.flatMap((g) => g.items);
  let chosen = '';
  let shown: HTMLElement[] = [];
  let active = -1;

  const label = (): string => all.find((o) => o.id === chosen)?.label ?? 'London';

  function setActive(i: number): void {
    active = i;
    // The active row is the one a reader is told is selected; the chosen city keeps its own mark.
    shown.forEach((o, n) => {
      o.classList.toggle('is-active', n === i);
      o.setAttribute('aria-selected', String(n === i));
    });
    const cur = shown[i];
    if (cur) {
      input.setAttribute('aria-activedescendant', cur.id);
      cur.scrollIntoView?.({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function close(): void {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    setChildren(count);
    setActive(-1);
  }

  function pick(id: string): void {
    chosen = id;
    input.value = label();
    close();
    onPick(id);
  }

  function option(o: OriginInfo, filtered: boolean): HTMLElement {
    const el = h(
      'div',
      { class: 'trip-city-option', role: 'option', id: `${listId}-${o.id}`, 'data-origin-id': o.id, 'aria-selected': 'false', ...(o.id === chosen ? { 'data-chosen': '1' } : {}) },
      h('span', null, o.label),
      h('span', { class: 'trip-city-meta' }, filtered ? `${countryName(o.country)} · ${codes(o)}` : o.kind === 'air' ? o.airports.join(' ') : ''),
    );
    el.addEventListener('click', () => pick(o.id));
    return el;
  }

  function open(query: string): void {
    const sections = pickerSections(groups, query);
    setChildren(
      list,
      sections.map((s) =>
        s.label === null
          ? s.items.map((o) => option(o, true))
          : h('div', { role: 'group', 'aria-label': s.label }, h('div', { class: 'trip-city-group', 'aria-hidden': 'true' }, s.label), s.items.map((o) => option(o, false))),
      ),
    );
    shown = [...list.querySelectorAll<HTMLElement>('[role=option]')];
    list.hidden = shown.length === 0;
    input.setAttribute('aria-expanded', String(shown.length > 0));
    setChildren(count, shown.length === 0 ? 'No city matches. Try a country or an airport code.' : query === '' ? '' : `${shown.length} ${shown.length === 1 ? 'city' : 'cities'} found.`);
    // While searching the best match is ready for Enter; in the full list the chosen city is.
    if (!list.hidden) makeRoom();
    setActive(query === '' ? shown.findIndex((o) => o.dataset['originId'] === chosen) : shown.length > 0 ? 0 : -1);
  }

  /** The height left under the field: above the on-screen keyboard (visual viewport) and above the tab bar. */
  function fit(): void {
    const vv = window.visualViewport;
    let bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
    if (bar && bar.height > 0 && bar.top > 0 && bar.top < bottom && bar.top > bottom / 2) bottom = bar.top;
    const room = bottom - input.getBoundingClientRect().bottom - 8;
    if (input.getBoundingClientRect().height > 0) list.style.maxHeight = `${Math.round(Math.max(96, Math.min(room, bottom * 0.6)))}px`;
  }

  /** On a phone the field goes to the top first (at once, no animation), so the list is where it can be seen. */
  function makeRoom(): void {
    if (window.innerWidth < 720 || window.innerHeight < 640) input.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    fit();
  }

  const onViewport = (): void => {
    if (!list.hidden) fit();
  };

  // The field's events are its own: the trip form must not read them as a change of the rules.
  input.addEventListener('input', (ev) => {
    ev.stopPropagation();
    open(input.value);
  });
  input.addEventListener('change', (ev) => ev.stopPropagation());
  input.addEventListener('focus', () => {
    input.select();
    window.visualViewport?.addEventListener('resize', onViewport);
  });
  input.addEventListener('click', () => {
    if (list.hidden) {
      input.select();
      open('');
    }
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (list.hidden) return open('');
      if (shown.length === 0) return;
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (step === 1 ? 0 : shown.length - 1) : (active + step + shown.length) % shown.length);
    } else if ((ev.key === 'Home' || ev.key === 'End') && !list.hidden && shown.length > 0) {
      ev.preventDefault();
      setActive(ev.key === 'Home' ? 0 : shown.length - 1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const id = list.hidden ? undefined : shown[active]?.dataset['originId'];
      if (id) pick(id);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      input.value = label();
      close();
    }
  });
  // A press on the list must not take the focus from the field.
  list.addEventListener('mousedown', (ev) => ev.preventDefault());
  const el = h('div', { class: 'trip-city-box' }, input, list, count);
  input.addEventListener('blur', () => {
    window.visualViewport?.removeEventListener('resize', onViewport);
    input.value = label();
    close();
  });
  return {
    input,
    el,
    setValue(id) {
      chosen = id;
      input.value = label();
    },
  };
}
