/** The three snow depths on the hero, the even-spread rule, merged dry hours and the closed sections. */
import { beforeEach, describe, expect, it } from 'vitest';
import { reloadPrefs } from '../lib/prefs';
import { mergeDry, summariseDay, type HourStep } from '../lib/hourly';
import { evenScores, evenText } from '../lib/rose';
import { sureLineParts } from '../lib/verdict';
import { sampleResort, sampleStore } from '../testing/sampleFixtures';
import { createResortView, depthRows, NOT_AVAILABLE } from './resort';
import type { ViewContext } from './types';

const NOW = Date.parse('2026-11-30T17:00:00Z');
async function mount(id: string, store = sampleStore()) {
  const c: ViewContext = { store, session: { day: 0, region: null }, replaceHash: () => undefined, now: () => NOW };
  const v = createResortView(c, id, null, null);
  document.body.append(v.el);
  await v.ready;
  return v.el;
}

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  document.body.innerHTML = '';
});

describe('the three snow depths', () => {
  it('never share a label or a way of being written', () => {
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      for (const day of sampleResort(id).days) {
        const rows = depthRows(day);
        expect(new Set(rows.map((r) => r.label)).size).toBe(3);
        const shown = rows.filter((r) => r.value !== NOT_AVAILABLE);
        expect(new Set(shown.map((r) => `${r.label}: ${r.value}`)).size).toBe(shown.length);
        for (const r of rows) expect(r.label).toMatch(r.key === 'new' ? /^New snow/ : r.key === 'powder' ? /^Modelled powder/ : /on the ground$/);
      }
    }
  });
  it('says where the ground depth came from, and "not available" for what is missing, never 0', () => {
    const day = sampleResort('val-disere').days[0]!;
    for (const r of depthRows(day).filter((x) => x.key === 'ground' && x.value !== NOT_AVAILABLE)) expect(r.value).toMatch(/from (the official bulletin|the weather model's grid square)/);
    const bare = { ...day, bands_summary: day.bands_summary.map((b) => ({ ...b, new_snow_24h_cm: null, ground_depth_cm: null })), cells: day.cells.map((c) => ({ ...c, powder_depth_cm: null })) };
    expect(depthRows(bare).map((r) => r.value)).toEqual([NOT_AVAILABLE, NOT_AVAILABLE, NOT_AVAILABLE]);
  });
});

describe('a mountain where every spot scores about the same', () => {
  const cells = (scores: number[], cls = 'powder') => scores.map((score) => ({ score, class: cls }));
  it('is under 3 points between best and worst, and never with missing data', () => {
    expect(evenScores(cells([89, 91, 90]))).toEqual({ low: 89, high: 91 });
    expect(evenScores(cells([88, 91]))).toBeNull();
    expect(evenScores(cells([0, 0], 'unknown'))).toBeNull();
    expect(evenText({ low: 89, high: 91 })).toBe('About the same on every side and height: 89 to 91.');
    expect(evenText({ low: 91, high: 91 })).toBe('About the same on every side and height: 91.');
  });
  it('says so in one line and folds the chart under "Show by facing"; otherwise the chart is in the open', async () => {
    const file = sampleResort('kiroro');
    for (const d of file.days) for (const c of d.cells) Object.assign(c, { score: 90, class: 'powder' });
    const even = await mount('kiroro', sampleStore({ resort: async () => file }));
    expect(even.querySelector<HTMLElement>('.resort-even')?.hidden).toBe(false);
    expect(even.querySelector('.resort-even')?.textContent).toBe('About the same on every side and height: 90.');
    const fold = even.querySelector('details.resort-rose-fold') as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    expect(fold.querySelectorAll('.rose-cell')).toHaveLength(24);
    document.body.innerHTML = '';
    const uneven = sampleResort('kiroro');
    for (const d of uneven.days) d.cells.forEach((c, i) => Object.assign(c, { score: 40 + i, class: 'powder' }));
    const root = await mount('kiroro', sampleStore({ resort: async () => uneven }));
    expect(root.querySelector<HTMLElement>('.resort-rose-fold')?.hidden).toBe(true);
    expect(root.querySelectorAll('.resort-rose-home .rose-cell')).toHaveLength(24);
  });
});

describe('dry hours in the list', () => {
  const step = (n: number, snow: number | null): HourStep => ({ n, startOffset: n * 3, endOffset: n * 3 + 3, startHour: (9 + n * 3) % 24, endHour: (12 + n * 3) % 24, dayBefore: n < 5, lift: n * 3 + 3 > 24, hours: [n], snowCm: snow, rainMm: 0, tempC: -n, windKmh: n, windDirDeg: 0, cloudPct: 0, freezingM: 0 });
  it('become one row, never across lift hours, and a missing number is not dry', () => {
    const night = mergeDry([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => step(n, n === 2 ? 1 : 0)));
    expect(night.map((s) => s.dry?.label ?? 'snow')).toEqual(['Dry', 'snow', 'Dry all night', 'Dry']);
    expect(night[2]).toMatchObject({ startHour: 18, endHour: 9, windKmh: 7 });
    expect(mergeDry([0, 1, 2, 3, 4, 5, 6, 7].map((n) => step(n, 0)))[0]?.dry?.label).toBe('Dry all day and night');
    expect(mergeDry([step(0, 0), step(1, null), step(2, 0)])).toHaveLength(3);
  });
});

describe('closed sections', () => {
  it('start closed, each with a real heading, and a chip link opens the one it names', async () => {
    const root = await mount('kiroro');
    for (const id of ['ensemble-heading', 'why-heading', 'facts-heading', 'prov-heading']) {
      const h2 = root.querySelector(`#${id}`) as HTMLElement;
      const d = h2.closest('details') as HTMLDetailsElement;
      expect(h2.tagName).toBe('H2');
      expect(d.open, id).toBe(false);
      expect(d.querySelector('summary .fold-sub')?.textContent, id).not.toBe('');
      (root.querySelector(`.resort-chips a[href="#${id}"]`) as HTMLElement).click();
      expect(d.open, id).toBe(true);
      expect(document.activeElement).toBe(h2);
    }
  });
  it('stay open when the day changes', async () => {
    const root = await mount('kiroro');
    const d = root.querySelector('#ensemble-heading')!.closest('details') as HTMLDetailsElement;
    d.open = true;
    (root.querySelector('[role=radio][data-day="2026-12-03"]') as HTMLElement).click();
    expect(d.isConnected && d.open).toBe(true);
  });
});

describe('how sure, in one line', () => {
  it('matches the confidence label and the kind of day', () => {
    expect(sureLineParts({ kind: 'today', confidence: 'high' })).toEqual({ word: 'Confident', reason: 'it is today and the weather models agree.' });
    expect(sureLineParts({ kind: 'forecast', confidence: 'medium' }).word).toBe('Fairly confident');
    expect(sureLineParts({ kind: 'forecast', confidence: 'low' }).word).toBe('Uncertain');
    expect(sureLineParts({ kind: 'past', confidence: 'high' }).reason).toMatch(/archived forecasts, not measurements/);
  });
  it('is what the hero shows', async () => {
    const root = await mount('kiroro');
    expect(root.querySelector('.resort-sure')?.textContent).toMatch(/^Forecast: (confident|fairly confident|uncertain).*\. It is today/);
  });
});

describe('the day summary wording', () => {
  it('names "the day before" once when the whole spell fell then', () => {
    const file = sampleResort('kiroro');
    const date = '2026-12-01';
    const hours = file.hourly.time;
    const snow = hours.map((t) => (t.startsWith('2026-11-30T10') || t.startsWith('2026-11-30T11') ? 2 : 0));
    const hourly = { ...file.hourly, bands: { ...file.hourly.bands, mid: { ...file.hourly.bands.mid, snowfall_cm: snow } } };
    const text = summariseDay(hourly, date, file.bands) ?? '';
    expect(text).toContain('Snow the day before, from about 09:00 to 11:00');
    expect(text.split('.')[0]!.match(/the day before/g)).toHaveLength(1);
  });
});
