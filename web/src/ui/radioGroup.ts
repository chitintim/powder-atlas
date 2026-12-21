import { nextDayIndex } from '../lib/dayStripKeys';
import { h, nextId } from './dom';

export interface RadioOption {
  value: string;
  label: string;
}

/** A compact radio group made of buttons: arrows move and select, one tab stop. */
export function createRadioGroup(opts: {
  label: string;
  options: readonly RadioOption[];
  selected: string;
  onChange: (value: string) => void;
  /** 'chips' draws separate pill buttons (a filter); the default is one segmented pill. */
  variant?: 'segmented' | 'chips';
}): { el: HTMLElement; select(value: string): void } {
  const chips = opts.variant === 'chips';
  const id = nextId('radio');
  let selected = opts.selected;
  const buttons: HTMLButtonElement[] = [];
  const group = h('div', { class: chips ? 'region-chips' : 'segmented', role: 'radiogroup', 'aria-labelledby': id });
  function paint(): void {
    buttons.forEach((b) => {
      const on = b.dataset.value === selected;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  opts.options.forEach((o, i) => {
    const b = h('button', { type: 'button', class: chips ? 'chip-btn' : 'seg-btn', role: 'radio', 'aria-checked': 'false', 'data-value': o.value, tabindex: '-1' }, o.label);
    const choose = (idx: number, focus: boolean) => {
      const to = opts.options[idx];
      if (!to) return;
      selected = to.value;
      paint();
      if (focus) buttons[idx]?.focus();
      opts.onChange(to.value);
    };
    b.addEventListener('click', () => choose(i, false));
    b.addEventListener('keydown', (ev) => {
      const next = nextDayIndex(ev.key, i, opts.options.length);
      if (next === null) return;
      ev.preventDefault();
      choose(next, true);
    });
    buttons.push(b);
    group.append(b);
  });
  paint();
  return {
    el: h('div', { class: 'seg-wrap' }, h('span', { id, class: chips ? 'visually-hidden' : 'field-label' }, opts.label), group),
    select(value) {
      selected = value;
      paint();
    },
  };
}
