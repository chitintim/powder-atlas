import { describe, expect, it } from 'vitest';
import { rawSample } from '../testing/sampleFixtures';
import { createAboutView } from '../views/about';
import sampleModel from '../../dev-data/sample-data/model.json';
import { validateModel } from '../data/modelFile';
import { renderModel } from '../views/model';
import { ACCURACY_LONG, ACCURACY_SHORT, SEASON_CAVEAT } from '../views/trip';
import { resultSummary } from '../views/tripResults';
import { LOOSEN_ALL } from './trip/fit';
import { NOT_MODELLED } from '../views/provenance';
import { GLOSSARY } from './glossary';
import { createPrefsControl } from '../ui/prefsControl';
import { CLASS_HELP, CLASS_LABELS, COMPONENT_INFO, CONFIDENCE_HELP, FLAG_LABELS } from './classes';

/** Ruling M14: our own words never borrow avalanche-forecast terms. */
const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i;

function hits(texts: string[]): string[] {
  return texts.filter((t) => BANNED.test(t));
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('our own wording (M14)', () => {
  it('uses the agreed words for wind_slab and wind_loaded', () => {
    expect(CLASS_LABELS.wind_slab).toBe('Wind-packed snow');
    expect(FLAG_LABELS.wind_loaded).toBe('Wind-drifted snow has collected here');
  });
  it('class, flag and component labels and help avoid the avalanche words', () => {
    const texts = [
      ...Object.values(CLASS_LABELS),
      ...Object.values(CLASS_HELP),
      ...Object.values(FLAG_LABELS),
      ...Object.values(COMPONENT_INFO).flatMap((c) => [c.label, c.help]),
      CONFIDENCE_HELP,
      ...NOT_MODELLED,
    ];
    expect(hits(texts)).toEqual([]);
  });
  it('the about page, outside its avalanche section, avoids them', () => {
    const el = createAboutView().el;
    el.querySelector('[aria-labelledby="about-ava"]')?.remove();
    const texts = [...el.querySelectorAll('h1, h2, p, li')].map((n) => n.textContent ?? '');
    expect(texts.length).toBeGreaterThan(10);
    expect(hits(texts)).toEqual([]);
  });
  it('the glossary and the settings text avoid them', () => {
    const texts = Object.values(GLOSSARY).flatMap((e) => [e.label, e.text]);
    expect(texts.length).toBeGreaterThan(40);
    expect(hits(texts)).toEqual([]);
    expect(hits([createPrefsControl().textContent ?? ''])).toEqual([]);
  });
  it('the geeky page’s own words, the trip notes and the trip result words avoid them', () => {
    const page = renderModel(validateModel(sampleModel), false);
    page.querySelector('.mdl-standing')?.remove();
    const texts = [...page.querySelectorAll('h1, h2, h3, p, li')].map((n) => n.textContent ?? '');
    expect(texts.length).toBeGreaterThan(10);
    expect(hits([...texts, ACCURACY_SHORT, ACCURACY_LONG, SEASON_CAVEAT, LOOSEN_ALL.label, resultSummary({ fits: [], doesNotFit: [], hasForecast: true })])).toEqual([]);
  });
  it('nor do the glossary, About or the geeky page advise going', () => {
    const texts = [...Object.values(GLOSSARY).map((e) => e.text), createAboutView().el.textContent ?? '', renderModel(validateModel(sampleModel), false).textContent ?? ''];
    expect(texts.filter((t) => /worth skiing|day to chase|you should go|go skiing now/i.test(t))).toEqual([]);
  });
  it('sample why-sentences and headlines avoid them', () => {
    const texts: string[] = [];
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      const f = rawSample(`resorts/${id}.json`) as Json;
      for (const d of f.days) {
        texts.push(d.headline);
        for (const c of d.cells) texts.push(...c.why);
      }
    }
    expect(texts.length).toBeGreaterThan(1000);
    expect(hits(texts)).toEqual([]);
  });
  it('why-sentences say "about" for depths and densities', () => {
    const f = rawSample('resorts/kiroro.json') as Json;
    const withNumbers = f.days.flatMap((d: Json) => d.cells.flatMap((c: Json) => c.why)).filter((t: string) => /\d+ (cm|kg)/.test(t));
    expect(withNumbers.length).toBeGreaterThan(50);
    expect(withNumbers.filter((t: string) => !/about/i.test(t))).toEqual([]);
  });
});

// ---- whole pages: the avalanche card, the terrain section, the home list and the real data ----
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { createAvalancheSection } from '../views/avalancheSection';
import { createHomeView } from '../views/home';
import { createResortView } from '../views/resort';
import { createTerrainSection, RANK_CAPTION } from '../views/terrainSection';
import { BACKCOUNTRY_TAG, BACKCOUNTRY_TOGGLE_LABEL } from './terrainRuns';
import { LIMITS_LINE, SCORE_CAPTION } from './classes';
import { sampleAvalanche, sampleResort, sampleStore, sampleTerrain } from '../testing/sampleFixtures';

/** The design's own verbatim texts say "safe"/"safety" on purpose (design 04, 06). Everything else is scanned. */
const ALLOWED = [STANDING_DISCLAIMER, SCORE_CAPTION, RANK_CAPTION];
const stripAllowed = (t: string) => ALLOWED.reduce((s, a) => s.split(a).join(''), t);

describe('whole pages avoid the avalanche words for our own output', () => {
  it('the avalanche card: our block and the standing text (the official bulletin is quoted, so only .av-recent is scanned for danger words)', async () => {
    const sec = createAvalancheSection({ avalanche: Promise.resolve(sampleAvalanche('hakuba')), now: () => Date.parse('2026-11-30T12:00:00Z') });
    sec.setDay(sampleResort('hakuba').days[3]!);
    await sec.ready;
    const block = sec.el.querySelector('.av-recent') as HTMLElement;
    expect(block.textContent).toBeTruthy();
    expect(hits([stripAllowed(block.textContent ?? '')])).toEqual([]);
    expect(/danger|rating|loading/i.test(block.textContent ?? '')).toBe(false);
  });
  it('the terrain section (with backcountry runs shown)', async () => {
    const f = sampleResort('kiroro');
    const day = f.days.find((d) => d.kind === 'today')!;
    const sec = createTerrainSection({
      resort: { id: 'hakkoda', name: 'Hakkoda', lat: 40.6, lon: 140.9, timezone: 'Asia/Tokyo', elevations: { base: 600, mid: 900, top: 1300 } },
      terrain: Promise.resolve(sampleTerrain('kiroro')),
      terrainIndex: Promise.resolve(null),
      date: day.date,
      cells: day.cells,
    });
    await new Promise((r) => setTimeout(r, 20));
    const label = [...sec.el.querySelectorAll('.terrain-filters label')].find((l) => l.textContent === BACKCOUNTRY_TOGGLE_LABEL);
    expect(label).toBeDefined();
    const box = label?.querySelector('input') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(sec.el.querySelector('.backcountry-list')).not.toBeNull();
    const text = stripAllowed(sec.el.textContent ?? '').split(BACKCOUNTRY_TAG).join('');
    expect(text.length).toBeGreaterThan(200);
    expect(hits([text])).toEqual([]);
  });
  it('the home list and the resort header, rose panel and notices', async () => {
    const store = sampleStore();
    const home = createHomeView({ store, session: { day: 0, region: null }, replaceHash: () => undefined }, { region: null, day: null });
    const texts = [...home.el.querySelectorAll('.rank-item, .home-notice, .lede')].map((n) => stripAllowed(n.textContent ?? ''));
    expect(texts.length).toBeGreaterThan(4);
    expect(hits(texts)).toEqual([]);
    const resort = createResortView({ store, session: { day: 0, region: null }, replaceHash: () => undefined, now: () => Date.parse('2026-11-30T17:00:00Z') }, 'kiroro', null);
    await resort.ready;
    const parts = ['.page-head', '.day-headline', '.best-line', '.why-panel', '.limits-line'].map((s) => stripAllowed(resort.el.querySelector(s)?.textContent ?? ''));
    expect(hits(parts)).toEqual([]);
    expect(LIMITS_LINE).not.toMatch(BANNED);
  });
  it('the real headlines and why-sentences, when the data folder is present', () => {
    const real = import.meta.glob('../../public/data/resorts/*.json', { eager: true, import: 'default' }) as Record<string, Json>;
    const texts: string[] = [];
    for (const f of Object.values(real)) {
      for (const d of f.days) {
        texts.push(d.headline);
        for (const c of d.cells) texts.push(...c.why);
      }
    }
    expect(hits(texts)).toEqual([]);
  });
});
