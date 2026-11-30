import { BAND_KEYS, type BandKey, type BandSummary, type Day } from '../data/types';
import { BAND_LABELS } from '../lib/classes';
import { compass16, dayParts, densityWord, fmtNum, fmtUnit } from '../lib/format';
import { h } from '../ui/dom';
import { noData, valueOrNoData } from '../ui/noData';

interface Row {
  label: string;
  help?: string;
  value: (b: BandSummary) => string;
}

export const range = (lo: number | null, hi: number | null): string => {
  if (lo === null && hi === null) return '–';
  if (lo === null) return `up to ${fmtNum(hi)}\u00a0°C`;
  if (hi === null) return `from ${fmtNum(lo)}\u00a0°C`;
  return `${fmtNum(lo)} to ${fmtNum(hi)}\u00a0°C`;
};

export const SUMMARY_ROWS: readonly Row[] = [
  { label: 'New snow, 24 h', value: (b) => fmtUnit(b.new_snow_24h_cm, 'cm') },
  { label: 'New snow, 72 h', value: (b) => fmtUnit(b.new_snow_72h_cm, 'cm') },
  {
    label: 'New-snow density',
    help: 'Under 70 very light, 70 to 100 light, 100 to 150 medium, over 150 heavy (kg/m³).',
    value: (b) => (b.new_snow_density_kg_m3 === null ? '–' : `${fmtNum(b.new_snow_density_kg_m3)}\u00a0kg/m³, ${densityWord(b.new_snow_density_kg_m3)}`),
  },
  { label: 'Refill during lift hours (09:00–16:00)', help: 'New snow that falls between 09:00 and 16:00 local time, while the lifts usually run.', value: (b) => fmtUnit(b.refill_lift_hours_cm, 'cm') },
  { label: 'Temperature range', value: (b) => range(b.temp_min_c, b.temp_max_c) },
  { label: 'Wet-bulb maximum', help: 'Wet-bulb temperature combines air temperature and humidity. Near 0 °C or above, snow turns to rain.', value: (b) => fmtUnit(b.wet_bulb_max_c, '°C', 1) },
  {
    label: 'Wind, strongest',
    value: (b) => (b.wind_max_kmh === null ? '–' : `${fmtNum(b.wind_max_kmh)}\u00a0km/h${b.wind_dir_deg === null ? '' : ` from ${compass16(b.wind_dir_deg)}`}`),
  },
  { label: 'Rain', value: (b) => fmtUnit(b.rain_mm, 'mm', 1) },
  { label: 'Freezing level', value: (b) => fmtUnit(b.freezing_level_m, 'm') },
  { label: 'Sunshine', value: (b) => fmtUnit(b.sunshine_h, 'h', 1) },
];

export function renderBandSummary(day: Day, elevations: Record<BandKey, number>): HTMLElement {
  const order: BandKey[] = [...BAND_KEYS].reverse();
  const byBand = new Map(day.bands_summary.map((b) => [b.band, b]));
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table summary-table' },
      h('caption', null, `Band summary for ${dayParts(day.date).long}`),
      h(
        'thead',
        null,
        h('tr', null, h('th', { scope: 'col' }, 'Measure'), order.map((b) => h('th', { scope: 'col' }, `${BAND_LABELS[b]} (${elevations[b]} m)`))),
      ),
      h(
        'tbody',
        null,
        SUMMARY_ROWS.map((row) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, row.label, row.help ? h('span', { class: 'row-help' }, row.help) : null),
            order.map((b) => {
              const bs = byBand.get(b);
              return h('td', null, bs ? valueOrNoData(row.value(bs)) : noData());
            }),
          ),
        ),
      ),
    ),
  );
}
