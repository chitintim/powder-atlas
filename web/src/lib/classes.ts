import type { ComponentKey, Flag, SnowClass } from '../data/types';

export const CLASS_LABELS: Record<SnowClass, string> = {
  cold_powder: 'Cold powder',
  powder: 'Powder',
  heavy_powder: 'Heavy powder',
  settled_powder: 'Settled powder',
  wind_affected: 'Wind affected',
  wind_slab: 'Wind-packed snow',
  dust_on_crust: 'Thin new snow on a crust',
  sun_crust: 'Sun crust',
  melt_freeze_crust: 'Melt-freeze crust',
  rain_crust: 'Rain crust',
  wet_snow: 'Wet snow',
  firm: 'Firm',
  unknown: 'Unknown',
};

export const CLASS_HELP: Record<SnowClass, string> = {
  cold_powder: 'Deep, very light, dry snow.',
  powder: 'Soft, loose snow of normal weight.',
  heavy_powder: 'Soft snow, but wet or dense, so it skis heavy.',
  settled_powder: 'Older snow that has settled but is still soft.',
  wind_affected: 'Wind has moved or packed the snow; patchy.',
  wind_slab: 'A stiff layer of wind-packed snow on top.',
  dust_on_crust: 'A thin layer of new snow over a hard crust.',
  sun_crust: 'The sun has made a hard surface crust.',
  melt_freeze_crust: 'Melted snow has refrozen hard.',
  rain_crust: 'Rain has frozen into a hard layer.',
  wet_snow: 'The surface is wet and sticky.',
  firm: 'Hard, packed snow with little loose snow.',
  unknown: 'Not enough information to judge.',
};

export const FLAG_LABELS: Record<Flag, string> = {
  wind_affected: 'Wind affected',
  wind_loaded: 'Wind-drifted snow has collected here',
  wind_scoured: 'Wind scoured',
  sun_affected: 'Sun affected',
  rain_on_snow: 'Rain on snow',
  refrozen: 'Refrozen',
  upside_down: 'Heavy over light',
  right_side_up: 'Light over heavy',
  thin_cover_unknown: 'Thin cover, unknown',
  rain_snow_line_near: 'Rain-snow line near',
};

/** The explanation behind "How sure" (the data calls it confidence). */
export const CONFIDENCE_HELP =
  '"How sure" says how far to trust a day. It is based on how far ahead the day is, and on how closely two weather models agree about it. It is about the weather forecast only. The powder score itself has never been checked against how skiing felt. It is not a probability.';

/** The plain version of confidence for lists: "How sure" (product vocabulary). */
const SURE_TEXT: Record<string, string> = { low: 'Not very sure', medium: 'Fairly sure', high: 'Pretty sure' };
export function sureText(c: string | null | undefined): string | null {
  return c ? (SURE_TEXT[c] ?? null) : null;
}

export const COMPONENT_INFO: Record<ComponentKey, { label: string; help: string }> = {
  depth: { label: 'Depth', help: 'How much soft, skiable snow lies on top. More is better, with diminishing returns.' },
  density: { label: 'Density', help: 'How light the surface snow is. Lower density feels more like powder.' },
  wind: { label: 'Wind', help: 'How much wind has moved or packed the snow. Wind-hit snow is stiffer and patchy.' },
  surface: { label: 'Surface', help: 'Whether the top layer is soft, or has a crust from sun, melt or rain.' },
  layering: { label: 'Layering', help: 'Whether the layers are stacked well. Light snow on heavy is good; heavy on light is not.' },
  underneath: { label: 'Underneath', help: 'What the snow sits on. A smooth, firm base beats a thin or rough one.' },
};

export const REGION_LABELS: Record<string, string> = {
  hokkaido: 'Hokkaido',
  tohoku: 'Tohoku',
  'niigata-nagano': 'Nagano & Niigata',
  'french-alps': 'French Alps',
  'benchmark-us': 'Utah (USA)',
  /** Not a real region: the home and Week-ahead filter for the resorts the visitor has starred. */
  my: 'My resorts',
};
export const REGION_ORDER = ['hokkaido', 'tohoku', 'niigata-nagano', 'french-alps', 'benchmark-us'];

/** The three heights, as a heading or a table cell (lower case in sentences: `verdict.BAND_WORDS`). */
export const BAND_LABELS = { base: 'Lower mountain', mid: 'Mid mountain', top: 'Upper mountain' } as const;

export function regionLabel(id: string): string {
  return REGION_LABELS[id] ?? id;
}

/** Design 04 section 2: shown wherever a score leads. */
export const SCORE_CAPTION = 'Powder quality for skiing. Not a safety rating. Not lift status.';
/** What the model leaves out, kept next to the rose. */
export const LIMITS_LINE =
  'The model does not know track-out, lift status or base depth. Snowfall comes from one square of the weather model’s grid and is the same at every height. Terrain shading shows sun direction, not shadows cast by other mountains.';
/** The same limits in plainer words for the resort page; "Data and limits" keeps the full line above. */
export const LIMITS_LINE_SHORT = 'The model does not know track-out, lift status or base depth. Snowfall is estimated for the whole mountain, not slope by slope.';
export const DRY_TEXT = 'No fresh snow in the last days. We do not know the state of the old snow.';
export const NO_DATA_CLASS_TEXT = 'No fresh snow data';

export interface ScoreReading {
  kind: 'normal' | 'dry' | 'unknown';
  /** One phrase for the class and scale step; never a positive scale word for a dry or unknown cell. */
  text: string;
  /** Short form for the class name alone. */
  className: string;
}

/**
 * How a class and score read together (design 04 section 2). `freshCm` is the new snow behind the cell:
 * a firm cell with none is a dry spell, and an unknown cell has no score to speak of, so neither carries the scale word.
 */
export function readScore(cls: SnowClass, stepLabel: string, freshCm: number | null | undefined): ScoreReading {
  if (cls === 'unknown') return { kind: 'unknown', text: NO_DATA_CLASS_TEXT, className: NO_DATA_CLASS_TEXT };
  if (cls === 'firm' && (freshCm ?? 0) <= 0) return { kind: 'dry', text: DRY_TEXT, className: 'No fresh snow' };
  return { kind: 'normal', text: `${CLASS_LABELS[cls]}, ${stepLabel}`, className: CLASS_LABELS[cls] };
}
