/** The score tile of a list row, a weekend day and the map card. No map library and no summary file here. */
import { freshBehind, type OutlookDay } from '../data/types';
import { readScore } from '../lib/classes';
import { scoreStep } from '../lib/scoreScale';
import { scoreTile, type ScoreTileOptions } from '../ui/scoreChip';

/** A dry or unknown reading gets no scale word: it must never sound like praise. */
export function outlookTile(outlook: OutlookDay | null, size: NonNullable<ScoreTileOptions['size']>, word = true, label?: string): HTMLElement {
  const opts = { size, ...(label ? { label } : {}) };
  if (!outlook) return scoreTile(null, opts);
  const reading = readScore(outlook.class, scoreStep(outlook.best_score).label, freshBehind(outlook));
  if (reading.kind === 'unknown') return scoreTile(null, { ...opts, wordText: 'no score' });
  if (reading.kind === 'dry') return scoreTile(outlook.best_score, { ...opts, wordText: 'no fresh snow' });
  return scoreTile(outlook.best_score, { ...opts, word });
}
