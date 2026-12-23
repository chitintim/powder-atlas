import { scoreStep } from '../lib/scoreScale';
import { h } from './dom';

/** A coloured, square-cornered tile that always prints the score (an en dash when there is none). */
export function scoreChip(score: number | null, className = 'score-chip'): HTMLElement {
  if (score === null) return h('span', { class: `${className} is-nodata`, 'data-step': 'none', role: 'img', 'aria-label': 'no data' }, '–');
  const step = scoreStep(score);
  const el = h('span', { class: className, 'data-step': step.id }, String(Math.round(score)));
  el.style.background = step.fill;
  el.style.color = step.ink;
  return el;
}

export interface ScoreTileOptions {
  /** Print the score word beside the tile ("91 Exceptional"). */
  word?: boolean;
  size?: 'sm' | 'md' | 'lg';
  /** What the number is, for the accessible name. Default "Powder score". */
  label?: string;
  /** A word to print and speak instead of the scale word, for a dry day ("No fresh snow"): never praise those. */
  wordText?: string;
}

const SIZE_CLASS = { sm: 'score-chip', md: 'score-chip score-chip-lg', lg: 'score-chip score-chip-xl' } as const;
const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * The tile, with its word when asked, read out as one thing: "Powder score 91 of 100, exceptional".
 * The word is `scoreStep().label`. For a dry or unknown reading (`readScore().kind`) pass `wordText`, or a null score.
 */
export function scoreTile(score: number | null, opts: ScoreTileOptions = {}): HTMLElement {
  const size = opts.size ?? 'md';
  const label = opts.label ?? 'Powder score';
  const word = score === null ? (opts.wordText ?? 'no data') : (opts.wordText ?? scoreStep(score).label);
  const name = score === null ? `${label}: ${word.toLowerCase()}` : `${label} ${Math.round(score)} of 100, ${word.toLowerCase()}`;
  const tile = scoreChip(score, SIZE_CLASS[size]);
  tile.setAttribute('aria-hidden', 'true');
  return h(
    'span',
    { class: `score-tile score-tile-${size}`, role: 'img', 'aria-label': name },
    tile,
    opts.word ? h('span', { class: 'score-word', 'aria-hidden': 'true' }, capital(word)) : null,
  );
}

export const SCORE_LEGEND_TEXT = 'Powder score, 0 to 100. Darker is better.';

/** The one visible line that goes where scores first appear on a page. */
export function scoreLegendLine(): HTMLElement {
  return h('p', { class: 'score-legend' }, SCORE_LEGEND_TEXT);
}
