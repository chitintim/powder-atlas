/** Pins the fixes to the resort page made after the four reviews. */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SNOW_CLASSES, FLAGS, type BandSummary, type Cell, type Day, type ResortFile } from '../data/types';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { scoreStep } from '../lib/scoreScale';
import { verdictSentence } from '../lib/verdict';
import { sampleResort, sampleStore } from '../testing/sampleFixtures';
import { createAvalancheSection } from './avalancheSection';
import { createDayDetail } from './dayDetail';
import { powderSentence } from './ensembleSection';
import { createResortView, DATE_GONE_TEXT, pickDate } from './resort';
import { createRose } from './roseView';
import { NOTHING_OBVIOUS_NOTE, renderSpoilers, RULES_OF_THUMB } from './spoilers';
import { createTimeline } from './timeline';
import type { ViewContext } from './types';

const NOW = Date.parse('2026-11-30T17:00:00Z');
const ctx = (store = sampleStore()): ViewContext => ({ store, session: { day: 0, region: null }, replaceHash: () => undefined, now: () => NOW });

async function mount(c = ctx(), date: string | null = null) {
  const v = createResortView(c, 'kiroro', null, date);
  document.body.append(v.el);
  await v.ready;
  return { v, root: v.el };
}

const cell = (over: Partial<Cell> = {}): Cell => ({ band: 'mid', aspect: 'S', score: 70, class: 'heavy_powder', flags: [], why: [], powder_depth_cm: 20, ...over }) as unknown as Cell;
const day = (cells: Cell[], over: Partial<Day> = {}): Day => ({ date: '2026-12-26', kind: 'forecast', headline: '', confidence: 'high', bands_summary: [] as BandSummary[], cells, ...over }) as Day;
const css = (name: string): string => readFileSync(resolve(process.cwd(), `src/styles/${name}.css`), 'utf8');

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  document.body.innerHTML = '';
});

describe('the verdict agrees with the score word', () => {
  it('every sentence it can produce: none reads as powder under a low score', () => {
    let low = 0;
    for (const cls of SNOW_CLASSES) {
      for (const flags of [[], ...FLAGS.map((f) => [f])]) {
        for (const depth of [0, 20, null]) {
          for (const score of [0, 8, 19, 20, 30, 39, 40, 60, 80, 100]) {
            for (const confidence of ['low', 'medium', 'high'] as const) {
              const text = verdictSentence(day([cell({ class: cls, score, flags, powder_depth_cm: depth })], { confidence }));
              expect(text, text).not.toMatch(/ sure\b/i);
              if (score >= 40) continue;
              low += 1;
              expect(text.replace(/^No good powder\./, ''), `${cls} ${score}`).not.toMatch(/powder/i);
              if (cls !== 'unknown' && !(cls === 'firm' && (depth ?? 0) <= 0)) {
                expect(text).toMatch(scoreStep(score).id === 'poor' ? /^No good powder\. The best spot is / : /^Only fair: /);
              }
            }
          }
        }
      }
    }
    expect(low).toBeGreaterThan(1000);
  });
  it('keeps the plain description from 40 up', () => {
    expect(verdictSentence(day([cell({ score: 40 })]))).toBe('Heavy powder on the mid mountain, best on south-facing slopes.');
  });
});

describe('what might spoil the skiing', () => {
  it('the empty state is not an all-clear', () => {
    const el = renderSpoilers(day([cell()]), { band: 'mid', aspect: 'S' });
    expect(el.textContent).toContain('Nothing more for the snow surface or lifts in the model.');
    expect(el.textContent).toContain(NOTHING_OBVIOUS_NOTE);
    expect(NOTHING_OBVIOUS_NOTE).toContain('it is not an all-clear');
  });
  it('a list carries the rules-of-thumb label and points to the avalanche section; drifted snow is listed', () => {
    const el = renderSpoilers(day([cell({ flags: ['wind_loaded'] })]), { band: 'mid', aspect: 'S' });
    expect(el.textContent).toContain('Wind-drifted snow has collected here.');
    expect(el.textContent).toContain(RULES_OF_THUMB);
    expect(el.querySelector('.resort-spoilers-scope a')?.getAttribute('href')).toBe('#avalanche-heading');
  });
});

describe('hour by hour', () => {
  it('states the freezing level the right way round, and the toggle keeps its name', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, { now: () => NOW });
    d.setDay(file.days.find((x) => x.kind === 'today')!.date);
    expect(d.el.querySelector('.hr-legend')?.textContent).toContain('Freezing level (below it, rain is possible)');
    const btn = d.el.querySelector('.hr-toggle') as HTMLButtonElement;
    btn.click();
    expect(btn.textContent).toBe('Show every hour');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    d.destroy();
  });
});

describe('forecast runs', () => {
  it('never says 10 in 10 or "all" short of certainty', () => {
    expect(powderSentence({ p_powder_day: 0.96, p_rain: 0.97 })).toBe('9 in 10 forecast runs give a powder day. 9 in 10 have rain.');
    expect(powderSentence({ p_powder_day: 0.999, p_rain: 0 })).not.toMatch(/all|10 in 10/i);
    expect(powderSentence({ p_powder_day: 1, p_rain: 1 })).toBe('All forecast runs give a powder day. All runs have rain.');
  });
});

describe('today comes from the clock', () => {
  const days = (kinds: Day['kind'][]): Day[] => kinds.map((kind, i) => day([], { kind, date: `2026-12-0${i + 1}` }));
  it('opens on the first day still to come, else the last day', () => {
    expect(pickDate(days(['past', 'forecast', 'forecast']), 0)).toBe('2026-12-02');
    expect(pickDate(days(['past', 'past']), 0)).toBe('2026-12-02');
    expect(pickDate(days(['past', 'past']), 3)).toBe('2026-12-02');
    expect(pickDate(days(['past', 'today', 'forecast']), 1)).toBe('2026-12-03');
  });
  it('a page without a today day calls no day Today', async () => {
    const store = sampleStore();
    const file: ResortFile = await store.getResort('kiroro');
    for (const d of file.days) if (d.kind === 'today') d.kind = 'past';
    const { root } = await mount(ctx(store));
    const on = root.querySelector('.day-strip [aria-checked="true"]');
    expect(on?.getAttribute('data-kind')).toBe('forecast');
    expect(root.querySelector('.day-strip')?.textContent).not.toContain('Today');
    expect(root.querySelector('.resort-depths')?.textContent).toContain('forecast');
  });
  it('says when a shared date is no longer there', async () => {
    const { root } = await mount(ctx(), '2030-01-01');
    expect(root.querySelector('.resort-date-gone')?.textContent).toBe(`${DATE_GONE_TEXT} today.`);
    // Above the hero, not below the week strip.
    expect(root.querySelector('.resort-alerts .resort-date-gone')).not.toBeNull();
  });
});

describe('the week strip starts in the first screen (structure and CSS, not measured)', () => {
  it('the hero holds only the short things, in order, and the strip is the first thing after it', async () => {
    const { root } = await mount();
    const hero = root.querySelector('.resort-hero') as HTMLElement;
    expect([...hero.children].map((n) => n.classList[0])).toEqual(['', 'resort-actions', 'resort-share-status', 'resort-glance', 'day-headline', 'resort-sure', 'av-notice', 'visually-hidden'].map((c) => c || undefined));
    expect(hero.querySelector('.eyebrow, .meta, .age-line')).toBeNull();
    expect(root.querySelector('.crumbs .eyebrow')).not.toBeNull();
    expect(root.querySelector('.resort-body')?.firstElementChild?.classList.contains('resort-week')).toBe(true);
    const sheet = css('resort');
    expect(sheet).toMatch(/\.page-head\.resort-hero\s*\{[^}]*padding-block:\s*0 var\(--sp-2\)/);
    expect(sheet).toMatch(/\.resort-hero \.resort-verdict\s*\{[^}]*font-size:\s*var\(--fs-md\)/);
    expect(sheet).toMatch(/\.resort-sure\s*\{[^}]*font-size:\s*var\(--fs-sm\)/);
  });
  it('the strip un-sticks in a short window', () => {
    expect(css('resort')).toMatch(/@media \(max-height: 30rem\)\s*\{\s*\.subbar\s*\{\s*position:\s*static/);
  });
});

describe('access', () => {
  it('announces a chosen day in one short line', async () => {
    const { root } = await mount();
    (root.querySelector('[role=radio][data-day="2026-12-04"]') as HTMLElement).click();
    expect(root.querySelector('.resort-day-status')?.textContent).toMatch(/^Fri 4: score \d+, [a-z ]+, (\d+\scm new|No new snow) by 09:00, forecast\.$/);
    expect(root.querySelector('.day-detail-summary')?.hasAttribute('aria-live')).toBe(false);
  });
  it('the rose has a two-tone ring, dashed on focus, and names the buttons that do the same job', () => {
    const rose = createRose({ cells: [cell()], elevations: { base: 1, mid: 2, top: 3 }, selected: { band: 'mid', aspect: 'S' }, onSelect: () => undefined });
    document.body.append(rose.el);
    expect(rose.el.querySelector('svg')?.getAttribute('aria-label')).toContain('buttons below the chart pick the same spots');
    (rose.el.querySelector('.rose-cell') as SVGElement).dispatchEvent(new Event('focusin', { bubbles: true }));
    expect(rose.el.querySelector('.rose-selection-inner.is-focus')?.getAttribute('d')).toBe(rose.el.querySelector('.rose-selection')?.getAttribute('d'));
    expect(css('resort')).toMatch(/\.rose-selection-inner\.is-focus\s*\{[^}]*stroke-dasharray/);
  });
  it('the timeline has no table wrapper until there is a table', () => {
    expect(createTimeline(sampleResort('kiroro').hourly).el.querySelector('.table-wrap')).toBeNull();
  });
  it('coming back to the tab keeps the bulletin as it was', async () => {
    const store = sampleStore();
    const s = createAvalancheSection({ avalanche: store.getAvalanche('val-disere'), now: () => NOW });
    document.body.append(s.el);
    s.setDay(sampleResort('val-disere').days[0]!);
    await s.ready;
    const first = s.el.querySelector('.av-body')!.firstElementChild;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(s.el.querySelector('.av-body')!.firstElementChild).toBe(first);
    expect(s.el.querySelector('.av-recent p')?.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    s.destroy();
  });
});

describe('units', () => {
  it('converts the reasons and notes written by the forecast', async () => {
    const store = sampleStore();
    const file = await store.getResort('kiroro');
    file.notes = ['Speeds are measured 10 m above ground.'];
    for (const d of file.days) for (const c of d.cells) c.why = ['About 30 cm of loose snow at -10 °C.'];
    const { root, v } = await mount(ctx(store));
    setPrefs({ units: { snow: 'in', temp: 'f', length: 'ft' } });
    const why = root.querySelector('.why-list')?.textContent ?? '';
    expect(why).toContain('in of loose snow');
    expect(why).not.toMatch(/\bcm\b|°C/);
    expect(root.querySelector('.resort-notes')?.textContent).toContain('ft');
    expect(root.querySelector('.ensemble table')?.textContent ?? '').not.toContain(' cm ');
    v.destroy?.();
  });
});
