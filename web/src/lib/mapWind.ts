/** The wind line under the map: model wind for the upper mountain at the hour on the time slider. */
import type { Hourly } from '../data/types';
import { fmtWind } from './units';
import { ASPECT_WORDS } from './verdict';
import { ASPECTS } from '../data/types';

export interface Wind {
  /** Compass bearing the wind comes from. */
  dirDeg: number;
  kmh: number;
}

export function windAt(hourly: Hourly, date: string, minutes: number): Wind | null {
  const stamp = `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:00`;
  const i = hourly.time.findIndex((t) => t.startsWith(stamp));
  if (i < 0) return null;
  const top = hourly.bands.top;
  const dirDeg = top.wind_dir_deg[i];
  const kmh = top.wind_kmh[i];
  return typeof dirDeg === 'number' && typeof kmh === 'number' && Number.isFinite(dirDeg) && Number.isFinite(kmh) ? { dirDeg, kmh } : null;
}

/** `minutes` is the time on the slider: the model's hour it falls in is named. */
export function windText(wind: Wind | null, minutes: number): string {
  const at = `Model wind, upper mountain, ${String(Math.floor(minutes / 60)).padStart(2, '0')}:00`;
  if (!wind) return `${at}: not available`;
  const from = ASPECT_WORDS[ASPECTS[Math.round((((wind.dirDeg % 360) + 360) % 360) / 45) % 8] as (typeof ASPECTS)[number]];
  return `${at}: from the ${from}, ${fmtWind(wind.kmh)}`;
}

/** Turn, in degrees, of an arrow that points down at 0: it then points the way the wind blows on the turned map. */
export const windArrowAngle = (dirDeg: number, mapBearing: number): number => (((dirDeg - mapBearing) % 360) + 360) % 360;
