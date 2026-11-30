import { scoreStep } from '../lib/scoreScale';
import { h } from './dom';

/** A coloured chip that always prints the score (an en dash when there is none). */
export function scoreChip(score: number | null, className = 'score-chip'): HTMLElement {
  if (score === null) return h('span', { class: `${className} is-nodata`, 'data-step': 'none' }, '–');
  const step = scoreStep(score);
  const el = h('span', { class: className, 'data-step': step.id }, String(Math.round(score)));
  el.style.background = step.fill;
  el.style.color = step.ink;
  return el;
}
