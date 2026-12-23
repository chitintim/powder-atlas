/** Pure helpers for the ensemble block and the home tag. No DOM. */
import { fmtSnow } from './units';
import type { BandSummary, ProbabilityBandDay, ProbabilityDay, ProbabilityFile, ProbabilityIndex, ProbabilityIndexDay } from '../data/types';

export const NO_ENSEMBLE_TEXT = 'No forecast runs for this resort';
export const NO_ENSEMBLE_DAY_TEXT = 'No forecast runs for this day.';
export const PAST_DAY_TEXT = 'Forecast runs only look ahead; nothing to show for past days';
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

/**
 * The one way of saying a share of the forecast runs, everywhere on the site: whole tenths, rounded down (as
 * summary.json's `in_10`), so 0.49 is never "5 in 10" and 10 means every run.
 */
export function inTen(share: number): number {
  return share >= 1 ? 10 : Math.max(0, Math.floor(share * 10 + 1e-9));
}

/** "7 in 10", "all" only when every run, "fewer than 1 in 10" below a tenth. */
export function inTenWords(share: number): string {
  const n = inTen(share);
  return n === 10 ? 'all' : n === 0 ? 'fewer than 1 in 10' : `${n} in 10`;
}

/** The plain share behind a powder-day tag, or null below one run in ten. */
export interface RunShare {
  /** Whole tenths, 1 to 10: how many of 10 forecast runs give a powder day. */
  tenths: number;
  /** "powder day: 4 in 10 runs" */
  short: string;
  /** "4 in 10 runs": for a narrow table cell */
  cell: string;
  /** "4 in 10 forecast runs give a powder day (mid mountain)" */
  full: string;
}

/** From the raw share, never the pipeline's 5 % display string, so lists and resort pages say the same number. */
// The second argument is accepted and ignored: callers still pass the display string.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function runShare(p: number, _display?: string): RunShare | null {
  const n = Number.isFinite(p) ? inTen(p) : 0;
  if (n === 0) return null;
  const words = inTenWords(p);
  const who = words === 'all' ? 'All' : words;
  return { tenths: n, short: `powder day: ${words} runs`, cell: `${words} runs`, full: `${who} forecast runs give a powder day (mid mountain)` };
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

/** The list pages' shares, or null when the runs are as old as the resort page refuses to summarise. */
export function currentShares(index: ProbabilityIndex | null, nowMs: number): ProbabilityIndex | null {
  if (!index) return null;
  const t = Date.parse(index.fetched_at ?? index.generated_at);
  return Number.isFinite(t) && (nowMs - t) / 3_600_000 > STALE_ENSEMBLE_HOURS ? null : index;
}

/** When the ensemble run was fetched, as of `nowMs`; computed at view time. `warning` is set when it is more than 18 hours old. */
export function ensembleFreshness(file: ProbabilityFile, nowMs: number): { line: string; warning: string | null } | null {
  const t = Date.parse(file.fetched_at ?? file.generated_at);
  if (!Number.isFinite(t)) return null;
  const hours = Math.max(0, (nowMs - t) / 3_600_000);
  const warning = hours > STALE_ENSEMBLE_HOURS ? `These forecast runs are ${relativeAge(hours).replace(/ ago$/, '')} old. A newer run may differ; treat these numbers as out of date.` : null;
  return { line: `Forecast runs fetched ${relativeAge(hours)}`, warning };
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
  return `The detailed model’s ${fmtSnow(det)} is outside the middle 8 in 10 forecast runs (${fmtSnow(lo)} to ${fmtSnow(hi)}). Treat this day as uncertain.`;
}

export function midNewSnow(bands: readonly BandSummary[]): number | null {
  return bands.find((b) => b.band === 'mid')?.new_snow_24h_cm ?? null;
}

/** The caveat: the file's first note, word for word. */
export function caveatNote(file: ProbabilityFile): string {
  return file.notes[0] as string;
}

/** The same caveat in plain words, shown with the figures; the file's full note stays with the numbers. */
export function plainCaveat(members: number): string {
  return `The weather model is run ${members} times, each from slightly different starting points. Each figure is a share of those ${members} runs, not a true chance. The runs tend to agree too much, and big snowfalls are often under-forecast. Nothing was done to correct this.`;
}

/** The file's own definition of a powder day (the note that says "A powder day here means ..."). */
export function powderDayNote(file: ProbabilityFile): string {
  // Older and newer files word this slightly differently; if the closing sentence is not found, the whole note is shown.
  return file.notes.find((n) => /powder day[^.]*\bmeans\b/i.test(n))?.split(/(?<=\.)\s+(?=It is )/)[0] ?? POWDER_DAY_FALLBACK;
}

export function modelLine(file: ProbabilityFile): string {
  const name = /^ecmwf/i.test(file.model.id) ? 'ECMWF' : file.model.provider || file.model.id;
  return `${file.model.members} forecast runs from ${name}, about ${Math.round(file.model.resolution_km)} km grid`;
}

/** 1181 -> "1,181". */
export function thousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "typical 12 cm, middle 80 % of runs 4-25 cm" with a proper dash between the numbers. Older files say "plausible range". */
export function rangeText(display: string): string {
  return display.replace(/plausible range|middle 80 % of (members|runs)/i, 'middle 8 in 10 runs').replace(/(\d)-(\d)/, '$1–$2');
}
