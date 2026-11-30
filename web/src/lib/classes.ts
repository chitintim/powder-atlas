import type { ComponentKey, Flag, SnowClass } from '../data/types';

export const CLASS_LABELS: Record<SnowClass, string> = {
  cold_powder: 'Cold powder',
  powder: 'Powder',
  heavy_powder: 'Heavy powder',
  settled_powder: 'Settled powder',
  wind_affected: 'Wind affected',
  wind_slab: 'Wind-packed snow',
  dust_on_crust: 'Dust on crust',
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

/** Confidence is a text label everywhere it is shown, never colour alone. */
export const CONFIDENCE_HELP =
  'Confidence says how far to trust a day. It is based on how far ahead the day is, and on how closely two weather models agree about it. It is not a probability.';

export function confidenceText(c: string): string {
  return `Confidence: ${c}`;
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
  'niigata-nagano': 'Niigata–Nagano',
  'french-alps': 'French Alps',
  'benchmark-us': 'Benchmarks',
};
export const REGION_ORDER = ['hokkaido', 'tohoku', 'niigata-nagano', 'french-alps', 'benchmark-us'];

export const BAND_LABELS = { base: 'Base', mid: 'Mid', top: 'Top' } as const;

export function regionLabel(id: string): string {
  return REGION_LABELS[id] ?? id;
}
