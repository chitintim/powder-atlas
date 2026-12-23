/** The words of the card shown when someone taps the powder map. */
import type { Cell } from '../data/types';
import { BAND_LABELS, readScore } from './classes';
import { getPrefs } from './prefs';
import { scoreStep } from './scoreScale';
import { cmToIn, fmtSnow, mToFt } from './units';
import { ASPECT_WORDS } from './verdict';
import type { ZoneHit } from './zones';

export const PATCH_NOTE = 'This is the whole patch at that height and facing, not the exact spot.';

/** "about 1,240 m" (to the nearest 10 m, or 50 ft). */
export function aboutHeight(metres: number): string {
  const ft = getPrefs().units.length === 'ft';
  const step = ft ? 50 : 10;
  const value = Math.round((ft ? mToFt(metres) : metres) / step) * step;
  return `about ${value.toLocaleString('en-GB')}\u00a0${ft ? 'ft' : 'm'}`;
}

/** "About 20 cm of modelled powder (15 to 30)." A missing number says so; it is never written as none. */
export function powderText(cell: Pick<Cell, 'powder_depth_cm' | 'powder_depth_low_cm' | 'powder_depth_high_cm'>): string {
  const { powder_depth_cm: cm, powder_depth_low_cm: lo, powder_depth_high_cm: hi } = cell;
  if (typeof cm !== 'number' || !Number.isFinite(cm)) return 'Modelled powder: not available.';
  if (cm <= 0) return 'No modelled powder here.';
  const bare = (v: number) => {
    if (getPrefs().units.snow !== 'in') return String(Math.round(v));
    const inches = cmToIn(v);
    return String(inches < 10 ? Math.round(inches * 10) / 10 : Math.round(inches));
  };
  const range = typeof lo === 'number' && typeof hi === 'number' && Number.isFinite(lo) && Number.isFinite(hi) && bare(lo) !== bare(hi) ? ` (${bare(lo)} to ${bare(hi)})` : '';
  return `About ${fmtSnow(cm)} of modelled powder${range}.`;
}

/** "Score 62, very good." A day with no fresh snow or no data says that instead of a scale word. */
export function scoreText(cell: Cell): string {
  const step = scoreStep(cell.score);
  const reading = readScore(cell.class, step.label, cell.powder_depth_cm);
  if (reading.kind === 'unknown') return 'No snow data for this day.';
  return `Score ${cell.score}, ${reading.kind === 'dry' ? 'no fresh snow' : step.label}.`;
}

/** "Mid mountain, north-east facing, about 1,240 m." The height is left out when the map cannot give one. */
export function placeText(hit: ZoneHit, elevationM: number | null): string {
  const height = elevationM !== null && Number.isFinite(elevationM) ? `, ${aboutHeight(elevationM)}` : '';
  return `${BAND_LABELS[hit.band]}, ${ASPECT_WORDS[hit.aspect]} facing${height}.`;
}

export function patchText(hit: ZoneHit, cell: Cell | null, elevationM: number | null): string {
  return cell ? `${placeText(hit, elevationM)} ${scoreText(cell)} ${powderText(cell)}` : `${placeText(hit, elevationM)} No score for this day.`;
}
