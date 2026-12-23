import { BAND_KEYS, type BandKey, type BandSummary, type Day } from '../data/types';
import { compass16, dayParts, densityWord, fmtNum } from '../lib/format';
import { BAND_LABELS } from '../lib/classes';
import { getPrefs } from '../lib/prefs';
import { fmtLength, fmtMm, fmtSnow, fmtTemp, fmtWind } from '../lib/units';
import { h } from '../ui/dom';
import { noData, valueOrNoData } from '../ui/noData';
import { createRadioGroup } from '../ui/radioGroup';

interface Row {
  label: string;
  help?: string;
  value: (b: BandSummary) => string;
}

export const GROUND_NOTE = 'Depth on the ground from the source named. A clue about cover, not proof that the ground is covered, and not an amount of powder.';

export const range = (lo: number | null, hi: number | null): string => {
  if (lo === null && hi === null) return '–';
  if (lo === null) return `up to ${fmtTemp(hi)}`;
  if (hi === null) return `from ${fmtTemp(lo)}`;
  return `${fmtTemp(lo)} to ${fmtTemp(hi)}`;
};

export const SUMMARY_ROWS: readonly Row[] = [
  { label: 'New snow, 24 h to 09:00', value: (b) => fmtSnow(b.new_snow_24h_cm) },
  { label: 'New snow, 72 h to 09:00', value: (b) => fmtSnow(b.new_snow_72h_cm) },
  {
    label: 'New-snow density',
    help: 'Under 70 very light, 70 to 100 light, 100 to 150 medium, over 150 heavy (kg/m³).',
    value: (b) => (b.new_snow_density_kg_m3 === null ? '–' : `${fmtNum(b.new_snow_density_kg_m3)}\u00a0kg/m³, ${densityWord(b.new_snow_density_kg_m3)}`),
  },
  { label: 'Snow falling while lifts run (09:00 to 16:00)', help: 'New snow that falls between 09:00 and 16:00 local time, while the lifts usually run.', value: (b) => fmtSnow(b.refill_lift_hours_cm) },
  { label: 'Temperature range', value: (b) => range(b.temp_min_c, b.temp_max_c) },
  { label: 'Snow-melt temperature (wet-bulb), highest', help: 'Wet-bulb temperature combines air temperature and humidity. Near freezing or above, snow turns to rain.', value: (b) => fmtTemp(b.wet_bulb_max_c, 1) },
  {
    label: 'Wind, strongest',
    value: (b) => (b.wind_max_kmh === null ? '–' : `${fmtWind(b.wind_max_kmh)}${b.wind_dir_deg === null ? '' : ` from ${compass16(b.wind_dir_deg)}`}`),
  },
  { label: 'Rain', value: (b) => fmtMm(b.rain_mm, getPrefs().units.snow === 'in' ? 2 : 1) },
  { label: 'Freezing level', value: (b) => fmtLength(b.freezing_level_m) },
  { label: 'Sunshine', value: (b) => (b.sunshine_h === null || !Number.isFinite(b.sunshine_h) ? '–' : `${fmtNum(b.sunshine_h, 1)}\u00a0h`) },
];

const shortDate = (iso: string): string => {
  const p = dayParts(iso);
  return `${p.day} ${p.month}`;
};

/** Where a ground-depth reading came from, in words: "from the official bulletin, 18 Dec". */
export function groundSourceText(source: string | null | undefined, date: string | null | undefined): string {
  const when = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `, ${shortDate(date)}` : '';
  if (source === 'bulletin') return `from the official bulletin${when}`;
  if (source === 'model cell') return `from the weather model's grid square${when}`;
  return `source not stated${when}`;
}

/** One sentence per height that has a reading, or an empty list when the data has none. */
export function groundLines(byBand: ReadonlyMap<BandKey, BandSummary>): { band: BandKey; text: string }[] {
  const out: { band: BandKey; text: string }[] = [];
  for (const band of [...BAND_KEYS].reverse()) {
    const b = byBand.get(band);
    const cm = b?.ground_depth_cm;
    if (!b || typeof cm !== 'number' || !Number.isFinite(cm) || b.ground_depth_source === 'none') continue;
    out.push({ band, text: `${fmtSnow(cm)} on the ground, ${groundSourceText(b.ground_depth_source, b.ground_depth_date)}` });
  }
  return out;
}

/** The height a phone shows, kept by the page so it survives a change of day. */
export interface BandChoice {
  band: BandKey;
}

const SHORT: Record<BandKey, string> = { top: 'Upper', mid: 'Mid', base: 'Lower' };

/**
 * "Snow by height": the table of numbers per height, then the base-depth evidence when the data has any. A phone shows
 * one height at a time (the other columns are hidden by the stylesheet); a wide screen shows all three.
 */
export function renderBandSummary(day: Day, elevations: Record<BandKey, number>, choice: BandChoice = { band: 'mid' }): HTMLElement {
  const order: BandKey[] = [...BAND_KEYS].reverse();
  const byBand = new Map(day.bands_summary.map((b) => [b.band, b]));
  const table = h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table summary-table' },
      h('caption', null, `Snow by height for ${dayParts(day.date).long}`),
      h(
        'thead',
        null,
        h('tr', null, h('th', { scope: 'col' }, 'Measure'), order.map((b) => h('th', { scope: 'col', 'data-col': b }, `${BAND_LABELS[b]} (${fmtLength(elevations[b])})`))),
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
              return h('td', { 'data-col': b }, bs ? valueOrNoData(row.value(bs)) : noData());
            }),
          ),
        ),
      ),
    ),
  );
  const ground = groundLines(byBand);
  const picker = createRadioGroup({
    label: 'Height in the table',
    options: order.map((b) => ({ value: b, label: SHORT[b] })),
    selected: choice.band,
    onChange(v) {
      choice.band = v as BandKey;
      el.dataset.show = v;
    },
  });
  const el: HTMLElement = h(
    'div',
    { class: 'band-summary', 'data-show': choice.band },
    h('div', { class: 'band-pick' }, picker.el),
    table,
    ground.length === 0
      ? null
      : h(
          'div',
          { class: 'band-ground' },
          h('p', { class: 'small' }, GROUND_NOTE),
          h('ul', null, ground.map((g) => h('li', { 'data-band': g.band }, h('strong', null, BAND_LABELS[g.band]), `: ${g.text}`))),
        ),
  );
  return el;
}
