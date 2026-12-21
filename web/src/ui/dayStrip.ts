import type { DayKind } from '../data/types';
import { nextDayIndex } from '../lib/dayStripKeys';
import { h, nextId } from './dom';

export interface DayItem {
  /** Identifies the day to the caller: a date, or a day offset such as "+1". */
  key: string;
  kind: DayKind;
  /** Main text on the button, e.g. "Mon" or "Tomorrow". */
  primary: string;
  /** Second line, e.g. "30 Nov". */
  secondary?: string;
  /** Spoken name, e.g. "Mon 30 Nov". The kind and badge are added to it. */
  name: string;
  /** Show the Past / Today / Forecast line (default true). */
  showKind?: boolean;
  /** Optional short text under the date, e.g. the day's best score. */
  badge?: string | null;
}

export interface DayStripOptions {
  items: readonly DayItem[];
  selected: string;
  label: string;
  onSelect: (key: string) => void;
}

export interface DayStrip {
  el: HTMLElement;
  select(key: string): void;
}

const KIND_TEXT: Record<DayKind, string> = { past: 'Past', today: 'Today', forecast: 'Forecast' };

/** A radio group of days: arrows move and select, Home/End jump, one tab stop. */
export function createDayStrip(opts: DayStripOptions): DayStrip {
  const labelId = nextId('daystrip');
  let selected = opts.selected;
  const buttons: HTMLButtonElement[] = [];

  const group = h('div', { class: 'day-strip', role: 'radiogroup', 'aria-labelledby': labelId });
  const heading = h('span', { id: labelId, class: 'visually-hidden' }, opts.label);

  opts.items.forEach((item, i) => {
    const name = [item.name, KIND_TEXT[item.kind].toLowerCase(), item.badge ? `best ${item.badge}` : null].filter(Boolean).join(', ');
    const btn = h(
      'button',
      {
        type: 'button',
        class: item.showKind === false ? 'day-btn' : 'day-btn has-kind',
        role: 'radio',
        'aria-checked': 'false',
        'aria-label': name,
        'data-day': item.key,
        'data-kind': item.kind,
        tabindex: '-1',
      },
      item.showKind === false ? null : h('span', { class: 'day-kind', 'aria-hidden': 'true' }, KIND_TEXT[item.kind]),
      h('span', { class: 'day-wd', 'aria-hidden': 'true' }, item.primary),
      item.secondary ? h('span', { class: 'day-date', 'aria-hidden': 'true' }, item.secondary) : null,
      item.badge ? h('span', { class: 'day-badge', 'aria-hidden': 'true' }, item.badge) : null,
    );
    btn.addEventListener('click', () => choose(i, false));
    btn.addEventListener('keydown', (ev) => {
      const next = nextDayIndex(ev.key, i, opts.items.length);
      if (next === null) return;
      ev.preventDefault();
      choose(next, true);
    });
    buttons.push(btn);
    group.append(btn);
  });

  function paint(): void {
    buttons.forEach((b) => {
      const on = b.dataset.day === selected;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    // If the selected date is not in the list, keep the group reachable.
    if (!buttons.some((b) => b.tabIndex === 0) && buttons[0]) buttons[0].tabIndex = 0;
  }

  function choose(index: number, focus: boolean): void {
    const item = opts.items[index];
    const btn = buttons[index];
    if (!item || !btn) return;
    selected = item.key;
    paint();
    if (focus) btn.focus();
    if (typeof btn.scrollIntoView === 'function') btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    opts.onSelect(item.key);
  }

  paint();
  const el = h('div', { class: 'day-strip-wrap' }, heading, group);
  return {
    el,
    select(key) {
      selected = key;
      paint();
    },
  };
}
