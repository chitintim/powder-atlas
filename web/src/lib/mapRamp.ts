/**
 * Colours of the powder map. Same five score steps and the same meaning as the rest of the site (darker is better),
 * but the lowest step is a clear blue-grey instead of near-white, so a poor day never looks like an empty map.
 * The legend shows these colours as they appear on the map: blended over the basemap at the current opacity.
 */
import { fmtSnow } from './units';
import { scoreStep, SCORE_STEPS, stepRange } from './scoreScale';

/** Poor to exceptional. */
export const MAP_RAMP: readonly string[] = ['#b7c9e6', '#86abe3', '#5585d8', '#2f5cc0', '#1c3796'];
/** A patch with no value: a warm grey, unlike any step. */
export const MAP_NO_VALUE = '#9a948c';
/** The basemap's land colour (OpenFreeMap positron and dark). */
export const MAP_LAND = { light: '#f2f3f0', dark: '#0c0c0c' } as const;

export const rampColour = (score: number): string => MAP_RAMP[SCORE_STEPS.indexOf(scoreStep(score))] as string;

/** `fg` drawn over `bg` at `opacity`, as #rrggbb. */
export function compositeHex(fg: string, bg: string, opacity: number): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const under = rgb(bg);
  return `#${rgb(fg)
    .map((v, i) => Math.round(v * opacity + (under[i] as number) * (1 - opacity)).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Lower edge, in cm, of each modelled powder step. */
export const DEPTH_EDGES_CM: readonly number[] = [0, 5, 15, 30, 50];

/** Step 0 to 4 for a modelled powder depth, or -1 when there is no number. */
export function depthStep(cm: number | null | undefined): number {
  if (typeof cm !== 'number' || !Number.isFinite(cm)) return -1;
  let step = 0;
  for (let i = 1; i < DEPTH_EDGES_CM.length; i++) if (cm >= (DEPTH_EDGES_CM[i] as number)) step = i;
  return step;
}

/** "Under 5 cm", "5 to 15 cm", ..., "50 cm or more", in the visitor's snow unit. */
export function depthStepLabels(): string[] {
  const n = (cm: number) => fmtSnow(cm).replace(/\s?(cm|in)$/, '');
  return DEPTH_EDGES_CM.map((edge, i) => {
    const next = DEPTH_EDGES_CM[i + 1];
    if (i === 0) return `under ${fmtSnow(next as number)}`;
    return next === undefined ? `${fmtSnow(edge)} or more` : `${n(edge)} to ${fmtSnow(next)}`;
  });
}

export const scoreStepLabels = (): string[] => SCORE_STEPS.map((s) => `${stepRange(s)} ${s.label}`);
