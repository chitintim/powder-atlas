/**
 * Plain words for one resort day: the one-line verdict, the "how sure" reason and the best spot on the mountain.
 * Pure functions, no DOM. Everything here describes snow quality only. It never says anything about avalanche
 * conditions (the avalanche section owns that) and never calls base-depth evidence an amount of powder.
 */
import type { Aspect, BandKey, Cell, Confidence, Day, Flag, SnowClass } from '../data/types';
import { DRY_TEXT, readScore } from './classes';
import { scoreStep } from './scoreScale';

/** "lower mountain", "mid mountain", "upper mountain": the product's words for the three heights. */
export const BAND_WORDS: Record<BandKey, string> = { base: 'lower mountain', mid: 'mid mountain', top: 'upper mountain' };

export const ASPECT_WORDS: Record<Aspect, string> = {
  N: 'north',
  NE: 'north-east',
  E: 'east',
  SE: 'south-east',
  S: 'south',
  SW: 'south-west',
  W: 'west',
  NW: 'north-west',
};

/** "north-facing". */
export const facing = (a: Aspect): string => `${ASPECT_WORDS[a]}-facing`;

/** The cell with the highest score (the first one on a tie). */
export function bestCell(day: Day): Cell {
  return day.cells.reduce((m, c) => (c.score > m.score ? c : m), day.cells[0] as Cell);
}

/** How a skier would name the snow, by class. Dry and unknown cells are handled before this is used. */
const CLASS_PHRASE: Record<SnowClass, string> = {
  cold_powder: 'Cold, dry powder',
  powder: 'Soft powder',
  heavy_powder: 'Heavy powder',
  settled_powder: 'Settled but still soft snow',
  wind_affected: 'Patchy, wind-hit snow',
  wind_slab: 'Stiff, wind-packed snow',
  dust_on_crust: 'A little new snow on a hard crust',
  sun_crust: 'Snow with a sun crust',
  melt_freeze_crust: 'A hard melt-freeze crust',
  rain_crust: 'A hard rain crust',
  wet_snow: 'Wet, sticky snow',
  firm: 'Firm, packed snow',
  unknown: 'Snow we cannot judge',
};

/**
 * The same, for a day the score calls only fair (20 to 39): no word that reads as a powder day, so the sentence agrees
 * with the score shown beside it.
 */
const FAIR_PHRASE: Record<SnowClass, string> = {
  cold_powder: 'some cold, dry snow',
  powder: 'some soft snow',
  heavy_powder: 'some heavy, wet-feeling snow',
  settled_powder: 'some settled snow',
  wind_affected: 'patchy, wind-hit snow',
  wind_slab: 'stiff, wind-packed snow',
  dust_on_crust: 'a little new snow on a hard crust',
  sun_crust: 'snow with a sun crust',
  melt_freeze_crust: 'a hard melt-freeze crust',
  rain_crust: 'a hard rain crust',
  wet_snow: 'wet, sticky snow',
  firm: 'firm, packed snow',
  unknown: 'snow we cannot judge',
};

/** One flag clause at most, in the order a skier would care. */
const FLAG_CLAUSE: readonly (readonly [Flag, string])[] = [
  ['rain_on_snow', 'Rain has fallen on the snow.'],
  ['rain_snow_line_near', 'The rain line is close to this height.'],
  ['wind_scoured', 'Wind has blown the snow off in places.'],
  ['wind_loaded', 'Wind-drifted snow has collected here.'],
  ['wind_affected', 'Wind has moved the snow around.'],
  ['refrozen', 'Melted snow has refrozen.'],
  ['sun_affected', 'Sun can change the surface.'],
];

/** "How sure" in the product's three words. */
export const SURE_WORDS: Record<Confidence, string> = { high: 'pretty sure', medium: 'fairly sure', low: 'not very sure' };

/** "Pretty sure", "Fairly sure", "Not very sure". */
export function sureWord(confidence: Confidence): string {
  const w = SURE_WORDS[confidence];
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** One reason for the "how sure" line, from the day's kind and its confidence label (see CONFIDENCE_HELP). */
export function sureReason(day: Pick<Day, 'kind' | 'confidence'>): string {
  if (day.kind === 'past') return 'This day has gone: it shows archived forecasts, not measurements.';
  if (day.kind === 'today') {
    return day.confidence === 'high' ? 'Today, and the weather models agree.' : 'Today, but the weather forecast for it is less certain.';
  }
  if (day.confidence === 'high') return 'Close to today, and the weather models agree.';
  if (day.confidence === 'medium') return 'Further ahead, or the weather forecast is less certain.';
  return 'Far ahead, the weather models disagree, or some data is missing.';
}

/** The best height and facing in words: "mid mountain, north-facing". */
export function bestSpotWords(cell: Pick<Cell, 'band' | 'aspect'>): string {
  return `${BAND_WORDS[cell.band]}, ${facing(cell.aspect)}`;
}

/** The sentence "Best: mid mountain, north-facing" (the product's wording for the best cell). */
export function bestLineText(day: Day): string {
  const c = bestCell(day);
  const r = readScore(c.class, scoreStep(c.score).label, c.powder_depth_cm);
  if (r.kind !== 'normal') return `Best spot: ${bestSpotWords(c)}, but ${r.kind === 'dry' ? 'there is no fresh snow' : 'we have no snow data for this day'}.`;
  return `Best: ${bestSpotWords(c)}.`;
}

/**
 * The one-line verdict for the selected day. It agrees with the score word shown beside it: a poor day says there is no
 * good powder, a fair one says "Only fair". "How sure" is about the weather forecast and has its own line.
 */
export function verdictSentence(day: Day): string {
  if (day.cells.length === 0) return 'No snow data for this day.';
  const c = bestCell(day);
  const step = scoreStep(c.score);
  const reading = readScore(c.class, step.label, c.powder_depth_cm);
  if (reading.kind === 'unknown') return 'We have no snow data for this day.';
  if (reading.kind === 'dry') return DRY_TEXT;
  const flag = FLAG_CLAUSE.find(([f]) => c.flags.includes(f))?.[1];
  const place = `on the ${BAND_WORDS[c.band]}, best on ${facing(c.aspect)} slopes.`;
  const main =
    step.id === 'poor'
      ? `No good powder. The best spot is ${bestSpotWords(c)}.`
      : step.id === 'fair'
        ? `Only fair: ${FAIR_PHRASE[c.class]} ${place}`
        : `${CLASS_PHRASE[c.class]} ${place}`;
  return [main, flag].filter(Boolean).join(' ');
}

/** Where a base-depth reading comes from, in words a skier would use. Null when the file has no reading. */
export function groundSourceWords(source: string | null | undefined): string | null {
  if (source === 'bulletin') return 'from the official bulletin';
  if (source === 'model cell') return "from the weather model's grid square";
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "18 Dec" from YYYY-MM-DD, or null. */
export function shortDate(iso: string | null | undefined): string | null {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const month = MONTHS[Number(m[1]) - 1];
  return month ? `${Number(m[2])} ${month}` : null;
}
