/** Pure helpers for the ensemble block and the home tag. No DOM. */
import type { BandSummary, ProbabilityBandDay, ProbabilityDay, ProbabilityFile, ProbabilityIndex, ProbabilityIndexDay } from '../data/types';

export const NO_ENSEMBLE_TEXT = 'No ensemble outlook for this resort';
export const NO_ENSEMBLE_DAY_TEXT = 'No ensemble outlook for this day.';
export const PAST_DAY_TEXT = 'Ensembles are forecasts; nothing to show for past days';
export const HOW_DIFFERENT_TEXT =
  'The score describes the snow surface from one detailed model run. This block shows how much the weather itself could differ.';
/** Used only when a file carries no note that defines a powder day. */
export const POWDER_DAY_FALLBACK =
  'A powder day here means 15 cm or more of new snow in the 24 hours to 09:00 local, with a mean new-snow density of 110 kg/m3 or less and under 1 mm of rain at that height.';

/** Same rounding as the pipeline's display strings: nearest 5 %, "< 5 %" below 2.5 %, "> 95 %" from 97.5 %. Never "0 %" or "100 %". */
export function displayPct(p: number): string {
  if (p < 0.025) return '< 5 %';
  if (p >= 0.975) return '> 95 %';
  return `${Math.round((p * 100) / 5) * 5} %`;
}

export function probabilityDay(file: ProbabilityFile, date: string): ProbabilityDay | null {
  return file.days.find((d) => d.date === date) ?? null;
}

export function indexDay(index: ProbabilityIndex, resortId: string, date: string): ProbabilityIndexDay | null {
  return index.resorts[resortId]?.find((d) => d.date === date) ?? null;
}

/** The text of the home-list tag, or null when the chance is "< 5 %" (or there is no value). */
export function homeTagText(day: ProbabilityIndexDay | null): string | null {
  if (!day) return null;
  const shown = displayPct(day.p_powder_day);
  return shown === '< 5 %' ? null : `Powder-day chance: ${shown}`;
}

export function bandDay(day: ProbabilityDay, band: ProbabilityBandDay['band']): ProbabilityBandDay | null {
  return day.per_band.find((b) => b.band === band) ?? null;
}

/**
 * Text only. When the detailed model's mid-band new snow (24 h) lies outside the ensemble's p10 to p90 range,
 * say so. Compared in whole centimetres, the same rounding the reader sees.
 */
export function outsideRangeCue(deterministicCm: number | null | undefined, mid: ProbabilityBandDay | null): string | null {
  if (deterministicCm === null || deterministicCm === undefined || !Number.isFinite(deterministicCm) || !mid) return null;
  const det = Math.round(deterministicCm);
  const lo = Math.round(mid.new_snow_cm.p10);
  const hi = Math.round(mid.new_snow_cm.p90);
  if (det >= lo && det <= hi) return null;
  return `The detailed model’s ${det} cm is outside the ensemble’s plausible range (${lo}–${hi} cm). Treat this day as uncertain.`;
}

export function midNewSnow(bands: readonly BandSummary[]): number | null {
  return bands.find((b) => b.band === 'mid')?.new_snow_24h_cm ?? null;
}

/** The caveat: the file's first note, word for word. */
export function caveatNote(file: ProbabilityFile): string {
  return file.notes[0] as string;
}

/** The file's own definition of a powder day (the note that says "A powder day here means ..."). */
export function powderDayNote(file: ProbabilityFile): string {
  return file.notes.find((n) => /powder day here means/i.test(n))?.split(/(?<=\.)\s+(?=It is )/)[0] ?? POWDER_DAY_FALLBACK;
}

export function modelLine(file: ProbabilityFile): string {
  const name = /^ecmwf/i.test(file.model.id) ? 'ECMWF' : file.model.provider || file.model.id;
  return `${file.model.members} members of the ${name} ensemble, about ${Math.round(file.model.resolution_km)} km grid`;
}

/** 1181 -> "1,181". */
export function thousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "typical 12 cm, plausible range 4-25 cm" with a proper dash between the numbers. */
export function rangeText(display: string): string {
  return display.replace(/(\d)-(\d)/, '$1–$2');
}
