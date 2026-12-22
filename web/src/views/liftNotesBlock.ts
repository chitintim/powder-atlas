import type { Day } from '../data/types';
import { localiseText } from '../lib/units';
import { h } from '../ui/dom';
import '../styles/context.css';

export const LIFT_NOTES_TITLE = 'On the lifts that day';
export const LIFT_NOTES_STANDING =
  "Rules of thumb from the weather model. They do not know whether a lift or piste is open, closed or on hold. Check the resort's own lift status.";

/** The selected day's lift notes as a plain list. With no notes the block is absent (null). */
export function renderLiftNotes(day: Day): HTMLElement | null {
  const notes = day.lift_notes ?? [];
  if (notes.length === 0) return null;
  return h(
    'section',
    { class: 'lift-notes-block', 'aria-labelledby': 'lift-notes-heading' },
    h('h2', { id: 'lift-notes-heading', class: 'lift-notes-title' }, LIFT_NOTES_TITLE),
    h('ul', { class: 'lift-notes-lines' }, notes.map((n) => h('li', null, localiseText(n)))),
    h('p', { class: 'small lift-notes-standing' }, LIFT_NOTES_STANDING),
  );
}
