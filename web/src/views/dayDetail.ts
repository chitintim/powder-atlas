import { BAND_KEYS, type BandKey, type ResortFile } from '../data/types';
import { buildSteps, mergeDry, BAND_ORDER_TOP_DOWN, BAND_WORDS, dayWindow, daysCovered, OVERNIGHT_HOURS, round50, stepRange, stepRangeSpoken, summariseDay, WINDOW_HOURS, WINDOW_START_HOUR, windowSeries, type HourStep, type ListStep, type StepHours } from '../lib/hourly';
import { dayGlanceBlock, glanceCutoffs } from './dayGlance';
import { dayGlance } from '../lib/dayGlance';
import { compass16, dayParts } from '../lib/format';
import { getPrefs, subscribe } from '../lib/prefs';
import { addDays } from '../lib/shareDate';
import { isStillForecast } from '../lib/snowLabel';
import { linePath } from '../lib/timeline';
import { fmtLength, fmtMm, fmtSnow, fmtTemp, fmtWind, unitLabels } from '../lib/units';
import { clear, h, s } from '../ui/dom';
import { createRadioGroup } from '../ui/radioGroup';
import { createTimeline } from './timeline';
import '../styles/dayDetail.css';

export interface DayDetail {
  el: HTMLElement;
  /** Show the hours of this local date (YYYY-MM-DD), one of the file's days. */
  setDay(date: string): void;
  destroy(): void;
}

const HOUR_MS = 3_600_000;
const W = 340;
const H = 168;
const PAD = { l: 8, r: 8, t: 22, b: 22 };

const BAND_PICK: { key: BandKey; label: string }[] = [
  { key: 'top', label: 'Upper' },
  { key: 'mid', label: 'Mid' },
  { key: 'base', label: 'Lower' },
];

/** Snow for a step: whole cm, "<1 cm" for a trace, "–" when there is none. */
function snowText(cm: number | null): string {
  if (cm === null || cm < 0.05) return '–';
  if (cm < 0.5) return getPrefs().units.snow === 'in' ? '<0.2\u00a0in' : `<${fmtSnow(1)}`;
  return fmtSnow(Math.round(cm), 0);
}

function rainText(mm: number | null): string {
  if (mm === null || mm < 0.1) return '–';
  return fmtMm(mm, mm < 10 ? 1 : 0);
}

const windText = (st: HourStep): string => (st.windKmh === null ? '–' : `${fmtWind(st.windKmh)}${st.windDirDeg === null ? '' : ` ${compass16(st.windDirDeg)}`}`);
const cloudText = (st: HourStep): string => (st.cloudPct === null ? '–' : `${Math.round(st.cloudPct)}%`);

/**
 * "The day, hour by hour" for one resort file: it follows the day strip through `setDay`.
 * The day is the data's own: the 24 hours to the 09:00 snapshot plus the lift hours to 16:00 (see `lib/hourly.ts`).
 */
export function createDayDetail(file: ResortFile, opts: { now?: () => number; timeZone?: string } = {}): DayDetail {
  const now = opts.now ?? (() => Date.now());
  let date: string | null = null;
  let band: BandKey = 'mid';
  let step: StepHours = 3;
  let timelineBuilt = false;

  // Not a live region: the page announces a short line when the day changes.
  const summary = h('p', { class: 'day-detail-summary' });
  const glanceHost = h('div', { class: 'hr-glance' });
  /** The longer words (freezing level, wind with its hour), with the hours. */
  const words = h('p', { class: 'hr-words' });
  const cutoffs = h('p', { class: 'small hr-cutoffs' });
  const note = h('p', { class: 'small hr-note' });
  const chartHost = h('div', { class: 'hr-chart-host' });
  const rowsHost = h('div', { class: 'hr-rows' });
  const tableHost = h('div');
  const body = h('div', { class: 'hr-body' });

  const picker = createRadioGroup({
    label: 'Height',
    options: BAND_PICK.map((b) => ({ value: b.key, label: b.label })),
    selected: band,
    onChange(v) {
      band = v as BandKey;
      render();
    },
  });
  const stepBtn = h('button', { type: 'button', class: 'hr-toggle', 'aria-pressed': 'false' }, 'Show every hour');
  stepBtn.addEventListener('click', () => {
    step = step === 3 ? 1 : 3;
    render();
  });

  const tableDetails = h('details', { class: 'hr-details' }, h('summary', null, 'Show the numbers as a table'), tableHost);

  const wholeHost = h('div');
  const wholeDetails = h('details', { class: 'hr-details hr-whole' }, h('summary', null, `See the whole ${daysCovered(file.hourly)} days`), wholeHost);
  wholeDetails.addEventListener('toggle', () => {
    if (!wholeDetails.open || timelineBuilt) return;
    timelineBuilt = true;
    drawWhole();
  });
  function drawWhole(): void {
    const tl = createTimeline(file.hourly, { now });
    clear(wholeHost);
    wholeHost.append(tl.el);
    tl.reveal();
  }

  const top = h('div', { class: 'hr-top' }, h('div', { class: 'hr-controls' }, picker.el), glanceHost);
  body.append(
    // The chart's own key and axis names say what it shows; the heading is for those who cannot see it.
    h('h3', { class: 'hr-sub visually-hidden' }, 'Freezing level and the mountain'),
    chartHost,
    h('details', { class: 'hr-details hr-list-fold' }, h('summary', null, 'Show the hours as a list'), words, cutoffs, stepBtn, rowsHost, tableDetails, wholeDetails),
  );

  const el = h(
    'section',
    { class: 'day-detail', 'aria-labelledby': 'day-detail-heading', 'data-resort-id': file.id },
    h('h2', { id: 'day-detail-heading' }, 'The day, hour by hour'),
    note,
    top,
    summary,
    body,
  );

  const elev = (k: BandKey): number => file.bands.find((b) => b.key === k)?.elevation_m ?? NaN;

  function buildChart(d: string): SVGElement | null {
    const w = dayWindow(file.hourly, d);
    if (!w) return null;
    const fl = windowSeries(file.hourly, d, file.hourly.freezing_level_m);
    const levels = fl.map((p) => p.v).filter((v): v is number => v !== null);
    const heights = BAND_KEYS.map(elev).filter(Number.isFinite);
    const all = [...levels, ...heights];
    if (all.length === 0) return null;
    const lo0 = Math.min(...all);
    const hi0 = Math.max(...all);
    const stepM = hi0 - lo0 > 6000 ? 2000 : hi0 - lo0 > 3000 ? 1000 : 500;
    const lo = Math.floor(lo0 / stepM) * stepM;
    const hi = Math.max(Math.ceil(hi0 / stepM) * stepM, lo + stepM);
    const x = (t: number) => PAD.l + (t / WINDOW_HOURS) * (W - PAD.l - PAD.r);
    const y = (m: number) => PAD.t + (1 - (m - lo) / (hi - lo)) * (H - PAD.t - PAD.b);

    const svg = s('svg', { class: 'hr-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', preserveAspectRatio: 'xMidYMid meet' });
    // Lift hours, lightly marked.
    svg.append(s('rect', { class: 'hr-lift-band', x: x(OVERNIGHT_HOURS), y: PAD.t, width: x(WINDOW_HOURS) - x(OVERNIGHT_HOURS), height: H - PAD.t - PAD.b }));
    svg.append(s('text', { class: 'hr-axis-text', x: x(OVERNIGHT_HOURS) + 3, y: PAD.t - 8 }, 'Lifts'));
    // Clock ticks every 6 hours: 12, 18, 00, 06, 12.
    for (let t = 3; t < WINDOW_HOURS; t += 6) {
      const hour = (WINDOW_START_HOUR + t) % 24;
      svg.append(s('line', { class: 'hr-grid', x1: x(t), x2: x(t), y1: PAD.t, y2: H - PAD.b }));
      svg.append(s('text', { class: 'hr-axis-text', x: x(t), y: H - 6, 'text-anchor': 'middle' }, `${String(hour).padStart(2, '0')}:00`));
    }
    // The three heights; where the freezing level is above a height, that stretch turns to the rain colour.
    const labels: Element[] = [];
    for (const k of BAND_ORDER_TOP_DOWN) {
      const e = elev(k);
      if (!Number.isFinite(e)) continue;
      svg.append(s('line', { class: 'hr-band-line', x1: x(0), x2: x(WINDOW_HOURS), y1: y(e), y2: y(e) }));
      for (const p of fl) {
        if (p.v !== null && p.v > e) svg.append(s('line', { class: 'hr-rain-seg', x1: x(p.offset), x2: x(p.offset + 1), y1: y(e), y2: y(e) }));
      }
      labels.push(s('text', { class: 'hr-axis-text', x: x(0) + 2, y: y(e) - 4 }, `${BAND_WORDS[k]}, ${fmtLength(e)}`));
    }
    svg.append(s('path', { class: 'hr-fl-line', d: linePath(fl.map((p) => p.v), (i) => x((fl[i] as { offset: number }).offset + 0.5), (v) => y(v)) }));
    labels.forEach((l) => svg.append(l));
    const range = levels.length ? `The freezing level runs from about ${fmtLength(round50(Math.min(...levels)))} to ${fmtLength(round50(Math.max(...levels)))} (an estimate). ` : 'No freezing level data. ';
    svg.setAttribute('aria-label', `${range}Heights: ${BAND_ORDER_TOP_DOWN.map((k) => `${BAND_WORDS[k]} ${fmtLength(elev(k))}`).join(', ')}. The same numbers are in the table below.`);
    return svg;
  }

  function buildLegend(): HTMLElement {
    return h(
      'ul',
      { class: 'hr-legend' },
      h('li', null, h('span', { class: 'hr-sw hr-sw-fl', 'aria-hidden': 'true' }), 'Freezing level (below it, rain is possible)'),
      h('li', null, h('span', { class: 'hr-sw hr-sw-rain', 'aria-hidden': 'true' }), 'Height is below the freezing level'),
      h('li', null, h('span', { class: 'hr-sw hr-sw-lift', 'aria-hidden': 'true' }), 'Lift hours, 09:00 to 16:00'),
    );
  }

  function nowStep(steps: HourStep[], d: string): number {
    const prev = addDays(d, -1);
    const w = dayWindow(file.hourly, d);
    const first = w ? file.hourly.time[w.indices[0] as number] : undefined;
    if (!prev || !first) return -1;
    const startMs = Date.parse(`${prev}T${String(WINDOW_START_HOUR).padStart(2, '0')}:00:00${first.slice(16)}`);
    if (!Number.isFinite(startMs)) return -1;
    const t = now();
    return steps.findIndex((st) => t >= startMs + st.startOffset * HOUR_MS && t < startMs + st.endOffset * HOUR_MS);
  }

  function sized(cls: string, pct: number): HTMLElement {
    const b = h('span', { class: cls });
    b.style.width = `${pct}%`;
    return b;
  }

  function dryRow(st: ListStep, isNow: boolean): HTMLElement {
    const { label, tempLo, tempHi } = st.dry!;
    const temp = tempLo === null ? '–' : fmtTemp(tempLo) === fmtTemp(tempHi) ? fmtTemp(tempLo) : `${fmtTemp(tempLo)} to ${fmtTemp(tempHi)}`;
    return h(
      'li',
      { class: `hr-step hr-dry${st.lift ? ' hr-lift' : ''}${isNow ? ' hr-now' : ''}`, 'aria-current': isNow ? 'time' : null },
      h('span', { class: 'hr-time' }, h('span', { 'aria-hidden': 'true' }, stepRange(st)), h('span', { class: 'visually-hidden' }, `${st.dayBefore ? 'The day before, ' : ''}${stepRangeSpoken(st)}`), isNow ? h('span', { class: 'hr-now-tag' }, 'Now') : null),
      h('span', { class: 'hr-prec-text hr-dry-text' }, label),
      h('span', { class: 'hr-meta' }, `${temp} · wind up to ${windText(st)}`),
    );
  }

  function row(st: HourStep, maxSnow: number, maxRain: number, isNow: boolean): HTMLElement {
    const snowPct = st.snowCm && st.snowCm >= 0.05 ? Math.max(4, (st.snowCm / maxSnow) * 100) : 0;
    const rainPct = st.rainMm && st.rainMm >= 0.1 ? Math.max(4, (st.rainMm / maxRain) * 100) : 0;
    const bits = [`${snowText(st.snowCm) === '–' ? '' : `${snowText(st.snowCm)} snow`}`, `${rainText(st.rainMm) === '–' ? '' : `${rainText(st.rainMm)} rain`}`].filter(Boolean);
    return h(
      'li',
      { class: `hr-step${st.lift ? ' hr-lift' : ''}${isNow ? ' hr-now' : ''}`, 'aria-current': isNow ? 'time' : null },
      h('span', { class: 'hr-time' }, h('span', { 'aria-hidden': 'true' }, stepRange(st)), h('span', { class: 'visually-hidden' }, `${st.dayBefore ? 'The day before, ' : ''}${stepRangeSpoken(st)}`), isNow ? h('span', { class: 'hr-now-tag' }, 'Now') : null),
      h(
        'span',
        { class: 'hr-prec' },
        h('span', { class: 'hr-bars', 'aria-hidden': 'true' }, sized('hr-bar hr-bar-snow', snowPct), sized('hr-bar hr-bar-rain', rainPct)),
        h('span', { class: 'hr-prec-text' }, bits.length ? bits.join(', ') : 'dry'),
      ),
      h('span', { class: 'hr-meta' }, `${fmtTemp(st.tempC)} · wind ${windText(st)} · cloud ${cloudText(st)}`),
    );
  }

  function buildRows(steps: HourStep[], d: string): HTMLElement {
    const maxSnow = Math.max(1, ...steps.map((st) => st.snowCm ?? 0));
    const maxRain = Math.max(1, ...steps.map((st) => st.rainMm ?? 0));
    const nowAt = nowStep(steps, d);
    const night = h('ul', { class: 'hr-list', 'aria-label': 'Before the lifts open' });
    const day = h('ul', { class: 'hr-list', 'aria-label': 'Lift hours' });
    // Every hour, when asked for, means every hour: only the 3-hour list folds dry runs together.
    const rows: ListStep[] = step === 3 ? mergeDry(steps) : steps;
    const nowStepN = steps[nowAt];
    rows.forEach((st) => {
      const isNow = nowStepN !== undefined && nowStepN.startOffset >= st.startOffset && nowStepN.startOffset < st.endOffset;
      (st.lift ? day : night).append(st.dry ? dryRow(st, isNow) : row(st, maxSnow, maxRain, isNow));
    });
    return h(
      'div',
      null,
      night.childElementCount ? h('p', { class: 'hr-group' }, 'Before the lifts open: 09:00 the day before to 09:00') : null,
      night,
      day.childElementCount ? h('p', { class: 'hr-group' }, 'Lift hours: 09:00 to 16:00') : null,
      day,
    );
  }

  function buildTable(steps: HourStep[], d: string): HTMLElement {
    const u = unitLabels();
    const head = ['Time (local)', `Snow (${u.snow})`, `Rain (${u.precip})`, `Temp (${u.temp})`, `Wind (${u.wind})`, 'Wind from', 'Cloud (%)', `Freezing level (${u.length})`];
    return h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'data-table' },
        h('caption', null, `${dayParts(d).long}, ${BAND_WORDS[band]}. Each row covers the clock hours shown. All numbers are model estimates.`),
        h('thead', null, h('tr', null, head.map((t) => h('th', { scope: 'col' }, t)))),
        h(
          'tbody',
          null,
          steps.map((st) =>
            h(
              'tr',
              null,
              h('th', { scope: 'row' }, `${st.dayBefore ? 'Day before ' : ''}${stepRange(st)}`),
              h('td', null, snowText(st.snowCm)),
              h('td', null, rainText(st.rainMm)),
              h('td', null, fmtTemp(st.tempC)),
              h('td', null, st.windKmh === null ? '–' : fmtWind(st.windKmh)),
              h('td', null, st.windDirDeg === null ? '–' : compass16(st.windDirDeg)),
              h('td', null, cloudText(st)),
              h('td', null, st.freezingM === null ? '–' : fmtLength(round50(st.freezingM))),
            ),
          ),
        ),
      ),
    );
  }

  function render(): void {
    const day = date ? file.days.find((x) => x.date === date) : undefined;
    const steps = date ? buildSteps(file.hourly, date, band, step) : [];
    if (!date || !day || steps.length === 0) {
      body.hidden = true;
      top.hidden = true;
      setSummary(date ? 'The hourly forecast does not reach this day. The daily numbers above still apply.' : '');
      note.textContent = '';
      return;
    }
    body.hidden = false;
    top.hidden = false;
    const kind = day.kind;
    const forecast = opts.timeZone ? isStillForecast(date, opts.timeZone, new Date(now())) : kind === 'forecast';
    const dailyNewSnowCm = band === 'mid' ? (day.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm ?? null) : null;
    words.textContent = summariseDay(file.hourly, date, file.bands, { kind, band, forecast, dailyNewSnowCm }) ?? '';
    const glance = dayGlance({ hourly: file.hourly, date, band, elevations: { base: elev('base'), mid: elev('mid'), top: elev('top') }, past: kind === 'past', newCm: day.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm ?? null });
    clear(glanceHost);
    if (glance) glanceHost.append(dayGlanceBlock(glance, day.lift_notes));
    cutoffs.textContent = `${glanceCutoffs()} In it, snow is for mid mountain and temperature for the ${BAND_WORDS[band]}.`;
    setSummary(glance ? glance.sentence : words.textContent);
    note.textContent =
      kind === 'past'
        ? 'This is a past day: archived forecasts, not measurements. Local hours.'
        : '';
    note.hidden = note.textContent === '';
    stepBtn.setAttribute('aria-pressed', String(step === 1));
    clear(chartHost);
    const chart = buildChart(date);
    if (chart) chartHost.append(chart, buildLegend());
    clear(rowsHost);
    rowsHost.append(buildRows(steps, date));
    clear(tableHost);
    tableHost.append(buildTable(steps, date));
  }

  function setSummary(text: string): void {
    summary.textContent = text;
    summary.hidden = text === '';
  }

  let unitsKey = JSON.stringify(getPrefs().units);
  const unsub = subscribe((p) => {
    if (date) render();
    const next = JSON.stringify(p.units);
    if (next === unitsKey) return;
    unitsKey = next;
    if (timelineBuilt) drawWhole();
  });
  setSummary('');
  body.hidden = true;
  top.hidden = true;

  return {
    el,
    setDay(d) {
      date = d;
      render();
    },
    destroy() {
      unsub();
    },
  };
}
