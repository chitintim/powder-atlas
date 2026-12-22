import type { DayKind } from '../data/types';
import { nextDayIndex } from '../lib/dayStripKeys';
import { isIsoDate } from '../lib/shareDate';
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

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const LONG = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * A day button for a calendar date (YYYY-MM-DD): "Sat" over "26", spoken as "Sat 26 Dec". Only today carries a
 * visible "Today" line; past days stay quiet (the strip dims them). Returns null for text that is not a date.
 */
export function dateDayItem(date: string, kind: DayKind, badge?: string | null): DayItem | null {
  if (!isIsoDate(date)) return null;
  const d = new Date(`${date}T00:00:00Z`);
  return { key: date, kind, primary: WEEKDAY.format(d), secondary: String(d.getUTCDate()), name: LONG.format(d).replace(',', ''), showKind: kind === 'today', ...(badge ? { badge } : {}) };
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
    const kind = item.name.startsWith(KIND_TEXT[item.kind]) ? null : KIND_TEXT[item.kind].toLowerCase();
    const name = [item.name, kind, item.badge ? `best ${item.badge}` : null].filter(Boolean).join(', ');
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

  /** Brings the selected day into view by moving the strip sideways only (the page does not jump). */
  function reveal(): void {
    const on = buttons.find((b) => b.dataset.day === selected);
    if (!on || group.scrollWidth <= group.clientWidth) return;
    group.scrollLeft = Math.max(0, on.offsetLeft - (group.clientWidth - on.offsetWidth) / 2);
  }

  paint();
  const el = h('div', { class: 'day-strip-wrap' }, heading, group);
  // The strip is not in the page yet: wait for layout, then open on the selected day (Today on first view).
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(reveal);
  return {
    el,
    select(key) {
      selected = key;
      paint();
      reveal();
    },
  };
}
