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

/** The text of the home-list tag, or null when the share is "< 5 %" (or there is no value). Uses the index's own display string when it has one. */
export function homeTagText(day: ProbabilityIndexDay | null): string | null {
  if (!day) return null;
  const shown = day.display_p_powder_day ?? displayPct(day.p_powder_day);
  return shown === '< 5 %' ? null : `Powder day in ${shown} of ensemble members (mid band)`;
}

export const STALE_ENSEMBLE_HOURS = 18;

function relativeAge(hours: number): string {
  if (hours < 1) return 'less than an hour ago';
  if (hours < 48) {
    const n = Math.round(hours);
    return `${n} ${n === 1 ? 'hour' : 'hours'} ago`;
  }
  return `${Math.round(hours / 24)} days ago`;
}

/** When the ensemble run was fetched, as of `nowMs`; computed at view time. `warning` is set when it is more than 18 hours old. */
export function ensembleFreshness(file: ProbabilityFile, nowMs: number): { line: string; warning: string | null } | null {
  const t = Date.parse(file.fetched_at ?? file.generated_at);
  if (!Number.isFinite(t)) return null;
  const hours = Math.max(0, (nowMs - t) / 3_600_000);
  const warning = hours > STALE_ENSEMBLE_HOURS ? `This ensemble run is ${relativeAge(hours).replace(/ ago$/, '')} old. A newer run may differ; treat these numbers as out of date.` : null;
  return { line: `Ensemble run fetched ${relativeAge(hours)}`, warning };
}

export function bandDay(day: ProbabilityDay, band: ProbabilityBandDay['band']): ProbabilityBandDay | null {
  return day.per_band.find((b) => b.band === band) ?? null;
}

/**
 * Text only. When the detailed model's mid-band new snow (24 h) lies outside the middle 80 % of members (p10 to p90),
 * say so. Compared in whole centimetres, the same rounding the reader sees. Trivial gaps (under 3 cm, with neither
 * side reaching 5 cm) stay quiet.
 */
export function outsideRangeCue(deterministicCm: number | null | undefined, mid: ProbabilityBandDay | null): string | null {
  if (deterministicCm === null || deterministicCm === undefined || !Number.isFinite(deterministicCm) || !mid) return null;
  const det = Math.round(deterministicCm);
  const lo = Math.round(mid.new_snow_cm.p10);
  const hi = Math.round(mid.new_snow_cm.p90);
  if (det >= lo && det <= hi) return null;
  const gap = det < lo ? lo - det : det - hi;
  if (gap < 3 && Math.max(det, hi) < 5) return null;
  return `The detailed model’s ${det} cm is outside the middle 80 % of ensemble members (${lo}–${hi} cm). Treat this day as uncertain.`;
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

/** "typical 12 cm, middle 80 % of members 4-25 cm" with a proper dash between the numbers. Older files say "plausible range". */
export function rangeText(display: string): string {
  return display.replace(/plausible range/i, 'middle 80 % of members').replace(/(\d)-(\d)/, '$1–$2');
}
