/**
 * The words the Share button hands out for one resort day. Pure: the caller passes the clock and the link, and the
 * amounts follow the visitor's units.
 */
import type { Day } from '../data/types';
import { SCORE_CAPTION, readScore } from './classes';
import { sureWords } from './compare';
import { ageLevel } from './dataAge';
import { localDateAt } from './days';
import { dayParts } from './format';
import { scoreStep } from './scoreScale';
import { isStillForecast, newSnowText } from './snowLabel';
import { bestCell, verdictSentence } from './verdict';

export interface ShareInput {
  resortName: string;
  /** The chosen day, as the data holds it. Without it there is nothing to share. */
  day: Day | undefined;
  /** When the forecast was made (the file's `generated_at`). */
  generatedAt: string;
  /** When its weather was fetched, when the file says so: it decides whether the forecast is old. */
  dataAt?: string | undefined;
  /** The resort's IANA time zone. */
  timeZone: string;
  url: string;
  now: number;
  /** The next-snow line (`nextSnowShareLine`), already hidden by age when old. */
  nextSnow?: string | null;
}

/** "Tue 23 Dec 16:00" in the resort's own clock. */
export function resortClock(iso: string, timeZone: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month').slice(0, 3)} ${get('hour')}:${get('minute')}`;
}

function scoreAndSnow(day: Day, forecast: boolean): string {
  const snow = day.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm;
  const known = typeof snow === 'number' && Number.isFinite(snow);
  const fresh = `${known ? 'Mid mountain: ' : ''}${newSnowText(known ? snow : null, { forecast })}.`;
  if (day.cells.length === 0) return `${fresh} ${verdictSentence(day)}`;
  const c = bestCell(day);
  const step = scoreStep(c.score);
  const reading = readScore(c.class, step.label, c.powder_depth_cm);
  if (reading.kind === 'unknown') return `${fresh} ${verdictSentence(day)}`;
  // A dry day is never praised, and its sentence about old snow is kept as the page says it.
  const score = `Powder score ${c.score} of 100, ${reading.kind === 'dry' ? 'no fresh snow' : step.label}.`;
  return `${score} ${fresh} ${verdictSentence(day)} Forecast: ${sureWords(day.confidence)}.`;
}

/** Goes out with every score, since the page's own notices do not travel with it. */
export const SHARE_CAVEAT = `${SCORE_CAPTION} Read the official avalanche bulletin.`;

/** The lines without the link, or null when the day is not in the data any more. */
export function shareLines(input: ShareInput): string[] | null {
  const { day } = input;
  if (!day) return null;
  // The time the weather was fetched, when known: a rebuilt page must not make old weather look new.
  const at = input.dataAt ?? input.generatedAt;
  const old = ageLevel(at, input.now) !== 'fresh';
  const now = new Date(input.now);
  const made = `${resortClock(at, input.timeZone)} (resort time).`;
  const when =
    day.date < localDateAt(input.timeZone, now)
      ? `This day has gone: archived forecast, not measurements, made ${made}`
      : `${old ? 'This is an old forecast, made' : 'Forecast made'} ${made}`;
  return [`${input.resortName}, ${dayParts(day.date).long}`, scoreAndSnow(day, isStillForecast(day.date, input.timeZone, now)), ...(input.nextSnow ? [input.nextSnow] : []), SHARE_CAVEAT, when];
}

/** The whole message, link last. */
export function shareText(input: ShareInput): string | null {
  const lines = shareLines(input);
  return lines ? [...lines, input.url].join('\n') : null;
}
