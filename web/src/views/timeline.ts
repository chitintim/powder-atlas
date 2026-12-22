import { BAND_KEYS, type BandKey, type Hourly } from '../data/types';
import { BAND_LABELS } from '../lib/classes';
import { getPrefs } from '../lib/prefs';
import { cToF, cmToIn, fmtMm, fmtSnow, fmtTemp, fmtWind, kmhToMph, mmToIn, unitLabels } from '../lib/units';
import { BAND_WORDS } from '../lib/verdict';
import { compass16, dayParts, fmtNum } from '../lib/format';
import { dayBoundaries, extent, linePath, linearScale, niceRange, nowIndex, sumSeries, ticks } from '../lib/timeline';
import { clear, h, s } from '../ui/dom';
import { noData, valueOrNoData } from '../ui/noData';
import { createRadioGroup } from '../ui/radioGroup';
import '../styles/timeline.css';

const HOUR_W = 5;
const TOP = 30;
const PANEL_H = { precip: 110, temp: 120, wind: 80 } as const;
const GAP = 22;
const Y_PRECIP = TOP;
const Y_TEMP = Y_PRECIP + PANEL_H.precip + GAP;
const Y_WIND = Y_TEMP + PANEL_H.temp + GAP;
const HEIGHT = Y_WIND + PANEL_H.wind + 10;
const AXIS_W = 52;

const DASH: Record<BandKey, string | null> = { top: null, mid: '7 4', base: '2 3' };

export interface TimelineView {
  el: HTMLElement;
  /** Scroll the chart so "now" (or the start) is in view. Call after the element is in the page. */
  reveal(): void;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export function summariseHourly(hourly: Hourly, band: BandKey): string {
  const first = hourly.time[0]?.slice(0, 10);
  const last = hourly.time[hourly.time.length - 1]?.slice(0, 10);
  const b = hourly.bands[band];
  const snow = extent(b.snowfall_cm) === null ? null : sumSeries(b.snowfall_cm);
  const rain = extent(b.rain_mm) === null ? null : sumSeries(b.rain_mm);
  const t = extent(b.temp_c);
  const w = extent(b.wind_kmh);
  const range = first && last ? `${dayParts(first).long} to ${dayParts(last).long}` : 'the period';
  return [
    `Hourly chart for the ${BAND_WORDS[band]}, ${range}.`,
    snow === null ? 'Snowfall: no data.' : `Total snowfall ${fmtSnow(snow)}.`,
    rain === null ? 'Rain: no data.' : `Total rain ${fmtMm(rain, 1)}.`,
    t ? `Temperature from ${fmtTemp(t[0])} to ${fmtTemp(t[1])}.` : '',
    w ? `Wind up to ${fmtWind(w[1])}.` : '',
    'The same numbers are in the table below the chart.',
  ]
    .filter(Boolean)
    .join(' ');
}

export function createTimeline(hourly: Hourly, opts: { now?: () => number } = {}): TimelineView {
  const now = opts.now ?? (() => Date.now());
  const n = hourly.time.length;
  const width = Math.max(1, n) * HOUR_W;
  let band: BandKey = 'mid';

  const x = (i: number) => i * HOUR_W + HOUR_W / 2;
  const chart = s('svg', { class: 'tl-chart', width, height: HEIGHT, viewBox: `0 0 ${width} ${HEIGHT}`, role: 'img' });
  const axis = s('svg', { class: 'tl-axis', width: AXIS_W, height: HEIGHT, viewBox: `0 0 ${AXIS_W} ${HEIGHT}`, 'aria-hidden': 'true' });
  const scroll = h('div', { class: 'tl-scroll', tabindex: '0', role: 'region', 'aria-label': 'Hourly chart, scrolls sideways' }, chart);
  // The scrolling wrapper is made with the table, so there is never an empty, focusable "Table" group.
  const tableHost = h('div', {});
  let tableBuilt = false;
  const details = h('details', { class: 'tl-details' }, h('summary', null, 'Show the hourly numbers as a table'), tableHost);

  const bounds = dayBoundaries(hourly.time);
  const nowIdx = nowIndex(hourly.time, now());

  function redraw(): void {
    clear(chart);
    clear(axis);
    const b = hourly.bands[band];
    // The chart is drawn in the chosen units, so its ticks are round numbers in them.
    const u = getPrefs().units;
    const unit = unitLabels(u);
    const convert = (list: readonly (number | null)[], f: (v: number) => number) => list.map((v) => (v === null ? null : f(v)));
    const same = (v: number) => v;
    const snowS = convert(b.snowfall_cm, u.snow === 'in' ? cmToIn : same);
    const rainS = convert(b.rain_mm, u.snow === 'in' ? mmToIn : same);
    const windS = convert(b.wind_kmh, u.wind === 'mph' ? kmhToMph : same);
    const temps = Object.fromEntries(BAND_KEYS.map((k) => [k, convert(hourly.bands[k].temp_c, u.temp === 'f' ? cToF : same)])) as Record<BandKey, (number | null)[]>;
    const freezing = u.temp === 'f' ? 32 : 0;
    const smallStep = u.snow === 'in' ? 0.1 : 1;

    // Day boundaries and labels (chart only).
    bounds.forEach((d, k) => {
      const xx = d.index * HOUR_W;
      chart.append(s('line', { x1: xx, x2: xx, y1: TOP - 6, y2: HEIGHT - 8, class: 'tl-day-line' }));
      const next = bounds[k + 1]?.index ?? n;
      if ((next - d.index) * HOUR_W > 60) chart.append(s('text', { x: xx + 4, y: 14, class: 'tl-day-label' }, dayParts(d.date).long));
    });

    // Panel 1: snowfall up, rain down.
    const snowMax = round1(niceRange(0, Math.max(smallStep, ...snowS.map((v) => v ?? 0)), smallStep)[1]);
    const rainMax = round1(niceRange(0, Math.max(smallStep, ...rainS.map((v) => v ?? 0)), smallStep)[1]);
    const upH = PANEL_H.precip * 0.68;
    const base = Y_PRECIP + upH;
    const downH = PANEL_H.precip - upH;
    const ySnow = linearScale(0, snowMax, base, Y_PRECIP);
    const yRain = linearScale(0, rainMax, base, base + downH);
    chart.append(s('line', { x1: 0, x2: width, y1: base, y2: base, class: 'tl-axis-line' }));
    snowS.forEach((v, i) => {
      if (v && v > 0) chart.append(s('rect', { x: i * HOUR_W + 0.5, y: ySnow(v), width: HOUR_W - 1, height: base - ySnow(v), class: 'tl-snow' }));
    });
    rainS.forEach((v, i) => {
      if (v && v > 0) chart.append(s('rect', { x: i * HOUR_W + 0.5, y: base, width: HOUR_W - 1, height: yRain(v) - base, class: 'tl-rain' }));
    });
    axis.append(
      s('text', { x: AXIS_W - 6, y: Y_PRECIP + 4, class: 'tl-tick', 'text-anchor': 'end' }, `${snowMax} ${unit.snow}/h`),
      s('text', { x: AXIS_W - 6, y: base + 4, class: 'tl-tick', 'text-anchor': 'end' }, '0'),
      s('text', { x: AXIS_W - 6, y: base + downH + 4, class: 'tl-tick', 'text-anchor': 'end' }, `${rainMax} ${unit.precip}/h`),
      s('text', { x: AXIS_W - 6, y: Y_PRECIP - 8, class: 'tl-axis-title', 'text-anchor': 'end' }, 'Snow'),
      s('text', { x: AXIS_W - 6, y: base + downH + 18, class: 'tl-axis-title', 'text-anchor': 'end' }, 'Rain'),
    );

    // Panel 2: temperature for all bands, 0 degC line.
    const all = BAND_KEYS.flatMap((k) => temps[k]);
    const ext = extent(all) ?? [freezing - 1, freezing + 1];
    const tStep = u.temp === 'f' ? 10 : 5;
    const [tLo, tHi] = niceRange(Math.min(ext[0], freezing - 1), Math.max(ext[1], freezing + 1), tStep);
    const yT = linearScale(tLo, tHi, Y_TEMP + PANEL_H.temp, Y_TEMP);
    ticks(tLo, tHi, tStep).forEach((v) => {
      chart.append(s('line', { x1: 0, x2: width, y1: yT(v), y2: yT(v), class: 'tl-grid' }));
      axis.append(s('text', { x: AXIS_W - 6, y: yT(v) + 4, class: 'tl-tick', 'text-anchor': 'end' }, `${fmtNum(v)}°`));
    });
    chart.append(s('line', { x1: 0, x2: width, y1: yT(freezing), y2: yT(freezing), class: 'tl-zero' }));
    chart.append(s('text', { x: width - 4, y: yT(freezing) - 4, class: 'tl-zero-label', 'text-anchor': 'end' }, `${freezing} ${unit.temp}`));
    axis.append(s('text', { x: AXIS_W - 6, y: Y_TEMP - 8, class: 'tl-axis-title', 'text-anchor': 'end' }, `Temp ${unit.temp}`));
    for (const k of BAND_KEYS) {
      const dash = DASH[k];
      chart.append(s('path', { d: linePath(temps[k], x, yT), class: `tl-temp tl-temp-${k}`, 'stroke-dasharray': dash }));
    }

    // Panel 3: wind.
    const wStep = u.wind === 'mph' ? 10 : 20;
    const wMax = niceRange(0, Math.max(wStep, ...windS.map((v) => v ?? 0)), wStep)[1];
    const yW = linearScale(0, wMax, Y_WIND + PANEL_H.wind, Y_WIND);
    chart.append(s('line', { x1: 0, x2: width, y1: yW(0), y2: yW(0), class: 'tl-axis-line' }));
    chart.append(s('path', { d: linePath(windS, x, yW), class: 'tl-wind' }));
    axis.append(
      s('text', { x: AXIS_W - 6, y: yW(wMax) + 4, class: 'tl-tick', 'text-anchor': 'end' }, `${wMax}`),
      s('text', { x: AXIS_W - 6, y: yW(0) + 4, class: 'tl-tick', 'text-anchor': 'end' }, '0'),
      s('text', { x: AXIS_W - 6, y: Y_WIND - 8, class: 'tl-axis-title', 'text-anchor': 'end' }, `Wind ${unit.wind}`),
    );

    // Now marker.
    if (nowIdx !== null) {
      const xx = nowIdx * HOUR_W;
      chart.append(s('line', { x1: xx, x2: xx, y1: TOP - 10, y2: HEIGHT - 8, class: 'tl-now' }), s('text', { x: xx + 4, y: TOP - 12 + 24, class: 'tl-now-label' }, 'Now'));
    }

    chart.setAttribute('aria-label', summariseHourly(hourly, band));
    if (tableBuilt) buildTable();
  }

  function buildTable(): void {
    const b = hourly.bands[band];
    const u = getPrefs().units;
    const unit = unitLabels(u);
    const num = (v: number | null | undefined, f: ((x: number) => number) | null, digits = 0) => valueOrNoData(fmtNum(v === null || v === undefined || !f ? v : f(v), digits));
    const snowIn = u.snow === 'in' ? cmToIn : null;
    const rainIn = u.snow === 'in' ? mmToIn : null;
    const temp = u.temp === 'f' ? cToF : null;
    const wind = u.wind === 'mph' ? kmhToMph : null;
    const rows = hourly.time.map((t, i) =>
      h(
        'tr',
        null,
        h('th', { scope: 'row' }, `${dayParts(t.slice(0, 10)).long} ${t.slice(11, 16)}`),
        h('td', null, num(b.snowfall_cm[i], snowIn, snowIn ? 2 : 1)),
        h('td', null, num(b.rain_mm[i], rainIn, rainIn ? 2 : 1)),
        h('td', null, num(b.temp_c[i], temp, 1)),
        h('td', null, num(b.wet_bulb_c[i], temp, 1)),
        h('td', null, num(b.wind_kmh[i], wind)),
        h('td', null, b.wind_dir_deg[i] === null || b.wind_dir_deg[i] === undefined ? noData() : compass16(b.wind_dir_deg[i] as number)),
        h('td', null, valueOrNoData(fmtNum(b.new_snow_density_kg_m3[i]))),
      ),
    );
    clear(tableHost);
    tableHost.append(
      h(
        'div',
        { class: 'table-wrap' },
        h(
        'table',
        { class: 'data-table' },
        h('caption', null, `Hourly values, ${BAND_WORDS[band]}. Times are local.`),
        h(
          'thead',
          null,
          h('tr', null, ['Time', `Snow (${unit.snow})`, `Rain (${unit.precip})`, `Temp (${unit.temp})`, `Snow-melt temp, wet-bulb (${unit.temp})`, `Wind (${unit.wind})`, 'Wind from', 'Snow density (kg/m³)'].map((t) => h('th', { scope: 'col' }, t))),
        ),
        h('tbody', null, rows),
        ),
      ),
    );
    tableBuilt = true;
  }

  details.addEventListener('toggle', () => {
    if (details.open && !tableBuilt) buildTable();
  });

  const picker = createRadioGroup({
    label: 'Height for snow, rain, wind and table',
    options: [...BAND_KEYS].reverse().map((k) => ({ value: k, label: BAND_LABELS[k] })),
    selected: band,
    onChange(v) {
      band = v as BandKey;
      redraw();
    },
  });

  redraw();

  const legend = h(
    'ul',
    { class: 'tl-legend' },
    h('li', null, h('span', { class: 'sw sw-snow', 'aria-hidden': 'true' }), 'Snowfall (bars up)'),
    h('li', null, h('span', { class: 'sw sw-rain', 'aria-hidden': 'true' }), 'Rain (bars down)'),
    BAND_KEYS.slice()
      .reverse()
      .map((k) => h('li', null, h('span', { class: `sw sw-line sw-${k}`, 'aria-hidden': 'true' }), `Temperature, ${BAND_WORDS[k]} (${k === 'top' ? 'solid' : k === 'mid' ? 'dashed' : 'dotted'} line)`)),
    h('li', null, h('span', { class: 'sw sw-wind', 'aria-hidden': 'true' }), 'Wind speed'),
  );

  const el = h(
    'div',
    { class: 'timeline' },
    picker.el,
    h('div', { class: 'tl-frame' }, axis, scroll),
    legend,
    h('p', { class: 'small' }, 'Snow and rain are the same model precipitation split by temperature, so the three heights differ by how warm each one is. Times are local.'),
    details,
  );

  return {
    el,
    reveal() {
      const target = nowIdx !== null ? nowIdx * HOUR_W - 120 : 0;
      scroll.scrollLeft = Math.max(0, target);
    },
  };
}
