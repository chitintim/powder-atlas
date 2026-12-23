/**
 * "What might spoil the skiing": one short list for the selected day, from the cells' flags and classes, the band numbers,
 * the pipeline's lift-day notes and (below the list) its weather context. Snow quality and lift or weather nuisances
 * only: nothing here is about avalanche conditions, and base-depth evidence is never called an amount of powder.
 */
import type { Aspect, BandKey, BandSummary, Cell, Day } from '../data/types';
import { fmtNum } from '../lib/format';
import { round50 } from '../lib/hourly';
import { fmtLength, fmtMm, fmtSnow, fmtWind, localiseText } from '../lib/units';
import { BAND_WORDS, facing, groundSourceWords, shortDate } from '../lib/verdict';
import { h } from '../ui/dom';
import { helpTerm } from '../ui/help';
import { jumpLink } from '../ui/jump';
import { CONTEXT_TITLE, renderContext } from './contextBlock';
import { LIFT_NOTES_STANDING } from './liftNotesBlock';

export interface Spoiler {
  /** Stable key: 'rain', 'wind', 'crust', 'sun', 'thin', 'flag-…', 'lift'. */
  id: string;
  text: string;
  /** A glossary term to offer next to the text. */
  term?: { id: string; label: string };
}

export interface SpoilerSpot {
  band: BandKey;
  aspect: Aspect;
}

export const NOTHING_OBVIOUS = 'Nothing more for the snow surface or lifts in the model.';
export const NOTHING_OBVIOUS_NOTE = 'This list is only about skiing quality, lifts and weather. It says nothing about avalanche conditions, so it is not an all-clear.';
export const SPOILERS_TITLE = 'What might spoil the skiing';
/** Under a list with items, so it never reads as the whole picture. The last words link to the avalanche section. */
export const SPOILERS_SCOPE = 'This list is about skiing quality, lifts and weather only. ';
export const RULES_OF_THUMB = 'These lines use rules of thumb on weather-model numbers. They have not been checked against observations.';

/** Wind (km/h) from which exposed lifts can be put on hold, and from which it is simply worth a mention. */
export const WIND_HOLD_KMH = 60;
export const WIND_NOTE_KMH = 45;
/** Hours of sun in the day from which a sunny facing is worth a mention. */
export const SUN_HOURS = 4;
/** Ground-depth evidence (cm) below which the cover is called thin. */
export const THIN_COVER_CM = 30;

const SUNNY_FACINGS: readonly Aspect[] = ['E', 'SE', 'S', 'SW', 'W'];
const CRUST_CLASSES: Readonly<Record<string, string>> = {
  sun_crust: 'A crust from the sun is likely on the surface.',
  melt_freeze_crust: 'Melted snow has refrozen into a hard crust.',
  rain_crust: 'Rain has frozen into a hard crust.',
  dust_on_crust: 'The new snow is only a thin layer over a hard crust.',
};
const FLAG_TEXT: Readonly<Record<string, string>> = {
  rain_on_snow: 'Rain has fallen on the snow here, so it can be heavy or crusty.',
  refrozen: 'Snow that melted has refrozen, so the surface can be hard.',
  wind_scoured: 'Wind has blown the snow off in places.',
  wind_affected: 'Wind has moved the snow around, so it can be patchy.',
  sun_affected: 'The sun has been on the snow here.',
  rain_snow_line_near: 'The rain line is close to this height, so the top of the snow may turn wet.',
  wind_loaded: 'Wind-drifted snow has collected here.',
};

function bandOf(day: Day, band: BandKey): BandSummary | undefined {
  return day.bands_summary.find((b) => b.band === band);
}

/** "from the official bulletin, 18 Dec" style source line, or null. */
export function groundEvidence(b: BandSummary | undefined): { cm: number; source: string; date: string | null } | null {
  if (!b || typeof b.ground_depth_cm !== 'number' || !Number.isFinite(b.ground_depth_cm)) return null;
  const source = groundSourceWords(b.ground_depth_source);
  if (!source) return null;
  return { cm: b.ground_depth_cm, source, date: shortDate(b.ground_depth_date) };
}

/**
 * The line for a height where the weather model's grid square holds less snow than the powder modelled there: the two
 * cannot both be right. Only for the grid-square source (a bulletin table keeps its own wording). Null otherwise.
 */
export function coverMismatch(b: BandSummary | undefined, powderCm: number | null | undefined): string | null {
  const ev = groundEvidence(b);
  if (!ev || b?.ground_depth_source !== 'model cell' || typeof powderCm !== 'number' || !(ev.cm < powderCm)) return null;
  const [ground, powder] = [fmtSnow(ev.cm), fmtSnow(powderCm)];
  // Two amounts that read the same are not worth a warning.
  if (ground === powder) return null;
  return `The weather model's grid square shows about ${ground} on the ground here, less than the ${powder} of powder modelled. One of the two is wrong, so treat this score with extra doubt.`;
}

/** The items for one day and the chosen spot (default: the best cell). Pure. */
export function spoilerItems(day: Day, spot: SpoilerSpot): Spoiler[] {
  const out: Spoiler[] = [];
  const cell: Cell | undefined = day.cells.find((c) => c.band === spot.band && c.aspect === spot.aspect);
  const where = `${BAND_WORDS[spot.band]}, ${facing(spot.aspect)}`;

  // Rain and the rain line.
  const wet = (['top', 'mid', 'base'] as const).filter((k) => (bandOf(day, k)?.rain_mm ?? 0) >= 0.5);
  if (wet.length > 0) {
    const highest = wet[0] as BandKey;
    const mm = bandOf(day, highest)?.rain_mm ?? 0;
    const fl = day.bands_summary.map((b) => b.freezing_level_m).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const level = fl.length > 0 ? ` The freezing level reaches about ${fmtLength(round50(Math.max(...fl)))}.` : '';
    const reach = highest === 'top' ? 'all the way up the mountain' : `up to the ${BAND_WORDS[highest]}`;
    out.push({ id: 'rain', text: `Rain in the forecast ${reach} (about ${fmtMm(mm, 1)} at the ${BAND_WORDS[highest]}).${level}`, term: { id: 'rain-line', label: 'What is the rain line?' } });
  }

  // Wind: strongest of the bands, and where it blows.
  const winds = day.bands_summary.filter((b) => typeof b.wind_max_kmh === 'number');
  const windiest = winds.reduce<BandSummary | null>((m, b) => (m === null || (b.wind_max_kmh as number) > (m.wind_max_kmh as number) ? b : m), null);
  if (windiest && (windiest.wind_max_kmh as number) >= WIND_NOTE_KMH) {
    const kmh = windiest.wind_max_kmh as number;
    const hold = kmh >= WIND_HOLD_KMH ? ' Exposed lifts can be put on hold.' : '';
    out.push({ id: 'wind', text: `Wind up to about ${fmtWind(kmh)} on the ${BAND_WORDS[windiest.band]}.${hold}`, ...(hold ? { term: { id: 'wind-hold', label: 'What is a wind hold?' } } : {}) });
  }

  // Crust, from the chosen spot's class and flags.
  if (cell) {
    const crust = CRUST_CLASSES[cell.class];
    if (crust) out.push({ id: 'crust', text: `${crust} (${where})`, term: { id: 'crust', label: 'What is a crust?' } });
    for (const f of cell.flags) {
      const text = FLAG_TEXT[f];
      if (!text) continue;
      // A flag that only repeats the crust line says nothing new.
      if (crust && (f === 'refrozen' || f === 'rain_on_snow') && cell.class !== 'dust_on_crust') continue;
      out.push({ id: `flag-${f}`, text: `${text} (${where})` });
    }
  }

  // Sun on a sunny facing.
  const sun = bandOf(day, spot.band)?.sunshine_h;
  if (typeof sun === 'number' && sun >= SUN_HOURS && SUNNY_FACINGS.includes(spot.aspect)) {
    out.push({ id: 'sun', text: `About ${fmtNum(sun)} hours of sun on ${facing(spot.aspect)} slopes on the ${BAND_WORDS[spot.band]}. The surface can soften or crust over.` });
  }

  // Thin cover: the flag, or ground-depth evidence under the limit. Evidence is shown with its source, never as powder.
  const ev = groundEvidence(bandOf(day, spot.band));
  const thinFlag = cell?.flags.includes('thin_cover_unknown') ?? false;
  if (thinFlag || (ev && ev.cm < THIN_COVER_CM)) {
    const evidence = ev ? ` Snow on the ground there: about ${fmtSnow(ev.cm)}, ${ev.source}${ev.date ? `, ${ev.date}` : ''}.` : '';
    out.push({ id: 'thin', text: `Cover may be thin on the ${BAND_WORDS[spot.band]}, so rocks and rough ground can show through.${evidence}`, term: { id: 'base-depth', label: 'What is base depth?' } });
  }

  const mismatch = coverMismatch(bandOf(day, spot.band), cell?.powder_depth_cm);
  if (mismatch) out.push({ id: 'cover-mismatch', text: mismatch });

  for (const n of day.lift_notes ?? []) out.push({ id: 'lift', text: localiseText(n) });
  return out;
}

/** The body of the "What might spoil the skiing" section: the list (or the empty-state words), then the weather context. */
export function renderSpoilers(day: Day, spot: SpoilerSpot): HTMLElement {
  const items = spoilerItems(day, spot);
  const hasLift = (day.lift_notes ?? []).length > 0;
  const context = renderContext(day, 3);
  // Several lines about the surface at one spot read much alike: the first stays out, the rest are one tap away.
  const more = items.filter((it) => it.id.startsWith('flag-')).slice(1);
  const line = (it: Spoiler): HTMLElement => h('li', { 'data-spoiler': it.id }, it.text);
  // The words explained sit together under "About these lines", so each list line stays short.
  const terms = [...new Map(items.flatMap((it) => (it.term ? [[it.term.id, it.term] as const] : []))).values()];
  return h(
    'div',
    { class: 'resort-spoilers' },
    items.length === 0
      ? h('p', { class: 'resort-spoilers-none' }, h('strong', null, NOTHING_OBVIOUS), ' ', NOTHING_OBVIOUS_NOTE)
      : [
          h('ul', { class: 'resort-spoiler-list' }, items.filter((it) => !more.includes(it)).map(line)),
          more.length === 0
            ? null
            : h('details', { class: 'resort-spoilers-more' }, h('summary', null, `${more.length} more about the surface there`), h('ul', { class: 'resort-spoiler-list' }, more.map(line))),
          h('p', { class: 'small resort-spoilers-scope' }, SPOILERS_SCOPE, jumpLink('avalanche-heading', 'For avalanche information see below.')),
        ],
    // That we do not know lift status is never folded away.
    hasLift ? h('p', { class: 'small resort-spoilers-note' }, LIFT_NOTES_STANDING) : null,
    items.length === 0
      ? null
      : h(
          'details',
          { class: 'resort-spoilers-about' },
          h('summary', null, 'About these lines'),
          h('p', { class: 'small resort-spoilers-rules' }, RULES_OF_THUMB),
          terms.map((t) => h('p', { class: 'small' }, helpTerm(t.id, t.label))),
        ),
    // Background only, and long: one tap away.
    context ? h('details', { class: 'resort-context' }, h('summary', null, CONTEXT_TITLE), context) : null,
  );
}
