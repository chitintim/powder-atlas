import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { DataValidationError, validateIndex, validateResortFile } from '../data/validate';
import type { ResortFile } from '../data/types';
import { rawSample, sampleStore } from '../testing/sampleFixtures';
import { renderBandSummary, range } from './bandSummary';
import { CONTEXT_STANDING, CONTEXT_TITLE } from './contextBlock';
import { renderLoadFailed, OFFICIAL_PAGE_LABEL } from './avalancheSection';
import { polygonsSkippedText } from './terrainSection';
import { createTimeline, summariseHourly } from './timeline';
import { rankResorts } from './home';
import { scoreDays } from '../lib/trip/ranking';
import { midNewSnow, outsideRangeCue } from '../lib/ensemble';
// The About page is its own chunk: loaded up front so the short waits below are enough.
import './about';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const raw = (id = 'kiroro') => rawSample(`resorts/${id}.json`) as Json;
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const NOW = Date.parse('2026-11-30T17:00:00Z');

const LINE = { text: 'Winds at about 1,400 m (850 hPa) will be from the west at about 45 km/h.', basis: 'description', source: null };
const RULE = { text: 'By the rule of thumb, air of -9 °C or colder is the guide level.', basis: 'rule', source: 'JMA briefing, Watanabe 2024' };

async function mountResort(file: Json, hash = '#/resort/kiroro'): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const f: ResortFile = validateResortFile(file);
  const app = createApp(root, sampleStore({ resort: async () => f }), null, { now: () => NOW });
  app.render();
  await flush();
  return root;
}

function withContext(n: number | undefined): Json {
  const r = raw();
  for (const d of r.days) {
    if (n === undefined) delete d.context;
    else d.context = [LINE, RULE, { ...LINE, text: 'Third line.' }].slice(0, n);
  }
  return r;
}

describe('regional context block', () => {
  beforeEach(() => {
    location.hash = '';
  });
  it('is absent with no lines or no field', async () => {
    for (const n of [undefined, 0]) {
      const root = await mountResort(withContext(n));
      expect(root.querySelector('.context-block')).toBeNull();
      expect(root.textContent).not.toContain(CONTEXT_STANDING);
    }
  });
  it('shows one description line without a source', async () => {
    const root = await mountResort(withContext(1));
    const block = root.querySelector('.context-block') as HTMLElement;
    expect(block.querySelector('h3')?.textContent).toBe(CONTEXT_TITLE);
    expect(block.querySelectorAll('li')).toHaveLength(1);
    expect(block.textContent).toContain(LINE.text);
    expect(block.textContent).not.toContain('Source:');
    expect(block.textContent).toContain(CONTEXT_STANDING);
    // It sits inside "What could spoil it", after the hour by hour and the mountain.
    expect(block.closest('[aria-labelledby="spoilers-heading"]')).not.toBeNull();
    expect((root.querySelector('#where-heading') as Element).compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('shows three lines; a source wherever the line has one, and none where it is null', async () => {
    const root = await mountResort(withContext(3));
    const items = [...root.querySelectorAll('.context-block li')];
    expect(items).toHaveLength(3);
    expect(items.map((li) => li.textContent?.includes('Source:'))).toEqual([false, true, false]);
    expect(items[1]?.textContent).toContain('Source: JMA briefing, Watanabe 2024');
  });
  it('shows the source of a description line (any basis) and of a line with a source and no rule basis', async () => {
    const r = raw();
    for (const d of r.days) d.context = [{ ...LINE, source: 'Steenburgh and Nakai 2020' }, { ...LINE, text: 'Second line.', basis: 'description', source: null }];
    const root = await mountResort(r);
    const items = [...root.querySelectorAll('.context-block li')];
    expect(items[0]?.textContent).toContain('Source: Steenburgh and Nakai 2020');
    expect(items[1]?.textContent).not.toContain('Source:');
  });
});

describe('context validation', () => {
  it('accepts 0 to 3 lines', () => {
    const r = raw();
    r.days[0].context = [];
    expect(validateResortFile(r).days[0]?.context).toEqual([]);
  });
  it('rejects 4 lines', () => {
    const r = raw();
    r.days[0].context = [LINE, LINE, LINE, LINE];
    expect(() => validateResortFile(r)).toThrow(/at most 3/);
  });
  it('rejects a missing or empty text, a bad basis and a non-string source', () => {
    for (const bad of [{ basis: 'rule', source: null }, { ...LINE, text: '  ' }, { ...LINE, basis: 'guess' }, { ...LINE, source: 5 }]) {
      const r = raw();
      r.days[0].context = [bad];
      expect(() => validateResortFile(r)).toThrow(DataValidationError);
    }
  });
});

describe('null daily values', () => {
  const nullDay = (): Json => {
    const r = raw();
    for (const b of r.days[4].bands_summary) for (const k of Object.keys(b)) if (k !== 'band') b[k] = null;
    return r;
  };
  it('validator accepts null summary values but not a missing key or a null elsewhere', () => {
    expect(() => validateResortFile(nullDay())).not.toThrow();
    const missing = raw();
    delete missing.days[0].bands_summary[0].rain_mm;
    expect(() => validateResortFile(missing)).toThrow(/rain_mm/);
    const bad = raw();
    bad.days[0].headline = null;
    expect(() => validateResortFile(bad)).toThrow(DataValidationError);
    const bad2 = raw();
    bad2.days[0].bands_summary[0].band = null;
    expect(() => validateResortFile(bad2)).toThrow(DataValidationError);
  });
  it('the band table shows a labelled dash, never null, NaN or 0', () => {
    const file = validateResortFile(nullDay());
    const day = file.days[4]!;
    const table = renderBandSummary(day, { base: 500, mid: 800, top: 1200 });
    const text = table.textContent ?? '';
    expect(text).not.toMatch(/null|NaN|undefined/);
    const cells = [...table.querySelectorAll('tbody td')];
    expect(cells.length).toBe(30);
    for (const c of cells) {
      expect(c.textContent).toBe('–');
      expect(c.querySelector('[aria-label="no data"]')).not.toBeNull();
    }
  });
  it('a half-known temperature range names the side it has', () => {
    expect(range(null, null)).toBe('–');
    expect(range(null, 3)).toBe('up to 3 °C');
    expect(range(-4, null)).toBe('from −4 °C');
  });
  it('the resort page renders a null day, with the avalanche and ensemble blocks, without error', async () => {
    const root = await mountResort(nullDay(), '#/resort/kiroro?day=+1');
    expect(root.querySelector('.summary-table .no-data')).not.toBeNull();
    expect(root.textContent).not.toMatch(/null|NaN|undefined/);
  });
  it('the ensemble cue ignores a null mid-band value', () => {
    const file = validateResortFile(nullDay());
    expect(midNewSnow(file.days[4]!.bands_summary)).toBeNull();
    expect(outsideRangeCue(null, null)).toBeNull();
  });
  it('the timeline summary says "no data" for an all-null band', () => {
    const r = raw();
    const hourly = validateResortFile(r).hourly;
    const n = hourly.time.length;
    hourly.bands.mid.snowfall_cm = Array(n).fill(null);
    hourly.bands.mid.rain_mm = Array(n).fill(null);
    hourly.bands.mid.wind_kmh = Array(n).fill(null);
    hourly.bands.mid.temp_c = Array(n).fill(null);
    hourly.bands.mid.wind_dir_deg = Array(n).fill(null);
    const text = summariseHourly(hourly, 'mid');
    expect(text).toContain('Snowfall: no data.');
    expect(text).toContain('Rain: no data.');
    expect(text).not.toMatch(/NaN|null|Infinity/);
    const tl = createTimeline(hourly);
    expect(tl.el.outerHTML).not.toMatch(/NaN|null|Infinity/);
  });
});

describe('a resort with 8 days', () => {
  function eightDay(): { idx: Json; file: Json } {
    const idx = rawSample('index.json') as Json;
    const file = raw();
    file.days = file.days.slice(0, 8);
    const entry = idx.resorts.find((r: Json) => r.id === 'kiroro');
    entry.outlook = entry.outlook.slice(0, 8);
    return { idx, file };
  }
  it('validates, ranks, and the home list marks the missing days', () => {
    const { idx, file } = eightDay();
    const index = validateIndex(idx);
    expect(validateResortFile(file).days).toHaveLength(8);
    const kiroro = index.resorts.find((r) => r.id === 'kiroro')!;
    expect(kiroro.outlook).toHaveLength(8);
    const ranked = rankResorts(index.resorts, 6, null);
    expect(ranked.at(-1)?.resort.id).toBe('kiroro');
    expect(ranked.at(-1)?.outlook).toBeNull();
    expect(rankResorts(index.resorts, 0, null).find((r) => r.resort.id === 'kiroro')?.outlook).not.toBeNull();
  });
  it('the trip planner calls days after the last one "beyond the outlook", not a score', () => {
    const { idx } = eightDay();
    const kiroro = validateIndex(idx).resorts.find((r) => r.id === 'kiroro')!;
    const last = kiroro.outlook.at(-1)!.date;
    const next = new Date(Date.parse(`${last}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const days = scoreDays([last, next], kiroro, null);
    expect(days.map((d) => d.status)).toEqual(['scored', 'beyond-horizon']);
    expect(days[1]?.score).toBeNull();
  });
  it('the resort page opens on a day it has, and its strip has 8 days', async () => {
    const { file } = eightDay();
    const root = await mountResort(file, '#/resort/kiroro?day=+6');
    expect(root.querySelectorAll('.day-strip .day-btn')).toHaveLength(8);
    expect(root.querySelector('.day-btn[aria-checked="true"]')).not.toBeNull();
  });
});

describe('follow-ups', () => {
  it('index accepts avalanche_url as a link or null and rejects other text', () => {
    const idx = rawSample('index.json') as Json;
    idx.resorts[0].avalanche_url = 'https://example.org/a';
    idx.resorts[1].avalanche_url = null;
    const ok = validateIndex(idx);
    expect(ok.resorts[0]?.avalanche_url).toBe('https://example.org/a');
    expect(ok.resorts[1]?.avalanche_url).toBeNull();
    const bad = rawSample('index.json') as Json;
    bad.resorts[0].avalanche_url = 'javascript:alert(1)';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(validateIndex(bad).skipped).toBe(1);
    warn.mockRestore();
  });
  it('the avalanche failure state links to the index URL when there is one', () => {
    const withUrl = renderLoadFailed('japan', undefined, 'https://example.org/a');
    const a = withUrl.flatMap((e) => [...e.querySelectorAll('a')]).find((x) => x.textContent === OFFICIAL_PAGE_LABEL);
    expect(a?.getAttribute('href')).toBe('https://example.org/a');
    const without = renderLoadFailed('japan', undefined, null);
    expect(without.map((e) => e.textContent).join(' ')).not.toContain(OFFICIAL_PAGE_LABEL);
  });
  it('terrain skipped-polygon line', () => {
    expect(polygonsSkippedText(20)).toBe('20 pistes mapped as areas in OpenStreetMap are not shown.');
    expect(polygonsSkippedText(1)).toContain('1 piste');
  });
  it('the about page mentions the context block', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    location.hash = '#/about';
    const root = document.getElementById('app') as HTMLElement;
    createApp(root, sampleStore(), null, { now: () => NOW }).render();
    await flush();
    expect(root.textContent).toContain('never change the score');
  });
});
