/**
 * "Show me round": one turn round the sides of the mountain, each view captioned with the upper mountain's score on the
 * side being looked at. A fixed order, never picked by score: it is a look round, not a list of places to go.
 */
import type { Aspect, Cell } from '../data/types';
import { BAND_LABELS, readScore } from './classes';
import { scoreStep } from './scoreScale';
import { ASPECT_BEARING } from './solar';
import { ASPECT_WORDS } from './verdict';

export const TOUR_PITCH = 60;
export const TOUR_MOVE_MS = 1800;
export const TOUR_DWELL_MS = 3200;

export interface TourStop {
  aspect: Aspect;
  /** Map bearing: the camera stands on the side it looks at. */
  bearing: number;
  caption: string;
}

export function tourStops(cells: readonly Cell[]): TourStop[] {
  return (['N', 'E', 'S', 'W'] as const).map((aspect) => {
    const cell = cells.find((c) => c.band === 'top' && c.aspect === aspect);
    let value = 'no score';
    if (cell) {
      const step = scoreStep(cell.score);
      const kind = readScore(cell.class, step.label, cell.powder_depth_cm).kind;
      value = kind === 'unknown' ? 'no snow data' : `${cell.score}, ${kind === 'dry' ? 'no fresh snow' : step.label}`;
    }
    return { aspect, bearing: (ASPECT_BEARING[aspect] + 180) % 360, caption: `${BAND_LABELS.top}, ${ASPECT_WORDS[aspect]}-facing: ${value}` };
  });
}
