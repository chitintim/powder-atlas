import { scoreStep } from '../lib/scoreScale';
import { h } from './dom';

/** A coloured chip that always prints the score. */
export function scoreChip(score: number, className = 'score-chip'): HTMLElement {
  const step = scoreStep(score);
  const el = h('span', { class: className, 'data-step': step.id }, String(Math.round(score)));
  el.style.background = step.fill;
  el.style.color = step.ink;
  return el;
}
