import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { rawProbability, sampleProbability, sampleResort, sampleStore } from '../testing/sampleFixtures';
import { buildHash } from '../lib/router';
import { NO_ENSEMBLE_TEXT, PAST_DAY_TEXT } from '../lib/ensemble';
import { createEnsembleSection, renderEnsembleBody } from './ensembleSection';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const NOW = Date.parse('2026-11-30T17:00:00Z');

async function mount(hash: string, store = sampleStore()): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  createApp(root, store, null, { now: () => NOW }).render();
  await flush();
  return root;
}
const block = (root: HTMLElement) => root.querySelector('section.ensemble') as HTMLElement;

describe('ensemble block on the resort page', () => {
  it('forecast day: heading, three band rows, table in the file’s own strings, definition, model, verbatim caveat', async () => {
    const root = await mount(buildHash({ name: 'resort', id: 'kiroro', day: 1 }));
    const b = block(root);
    expect(b.querySelector('h2')?.textContent).toBe('Chance of fresh snow (ensemble)');
    const file = sampleProbability('kiroro');
    const day = file.days[1]!;
    const rows = [...b.querySelectorAll('.ensemble-rows li')].map((li) => li.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/^Top \(1,181 m\): typical \d+ cm, plausible range \d+–\d+ cm$/);
    expect(rows[2]).toMatch(/^Base \(523 m\): /);
    const cells = [...b.querySelectorAll('tbody tr:first-child td')].map((td) => td.textContent);
    const top = day.per_band[2]!.display;
    expect(cells).toEqual([top.p_ge_5cm, top.p_ge_15cm, top.p_ge_30cm, top.p_rain, top.p_powder_day]);
    expect([...b.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual([
      'Band', 'Chance of 5 cm or more', 'Chance of 15 cm or more', 'Chance of 30 cm or more', 'Chance of rain at this band', 'Chance of a powder day',
    ]);
    expect(b.textContent).toContain('A powder day here means 15 cm or more of new snow in the 24 hours to 09:00 local, with a mean new-snow density of 110 kg/m3 or less and under 1 mm of rain at that height.');
    expect(b.textContent).toContain('51 members of the ECMWF ensemble, about 25 km grid');
    expect(b.textContent).toContain('The score describes the snow surface from one detailed model run. This block shows how much the weather itself could differ.');
    const caveat = b.querySelector('.ensemble-caveat') as HTMLElement;
    expect(caveat.textContent).toBe(file.notes[0]);
    expect(caveat.closest('[title], [hidden], details')).toBeNull();
  });
  it('is placed after the band summary', async () => {
    const root = await mount('#/resort/kiroro');
    const ids = [...root.querySelectorAll('section.card')].map((s) => s.getAttribute('aria-labelledby'));
    expect(ids.indexOf('ensemble-heading')).toBe(ids.indexOf('summary-heading') + 1);
  });
  it('changes with the selected day and says nothing for past days', async () => {
    const today = block(await mount('#/resort/kiroro')).querySelector('caption')?.textContent;
    const later = block(await mount(buildHash({ name: 'resort', id: 'kiroro', day: 2 }))).querySelector('caption')?.textContent;
    expect(today).toContain('Share of ensemble members');
    expect(later).not.toBe(today);
    const past = block(await mount(buildHash({ name: 'resort', id: 'kiroro', day: -1 })));
    expect(past.textContent).toContain(PAST_DAY_TEXT);
    expect(past.querySelector('table')).toBeNull();
  });
  it('shows "< 5 %" cells where the file says so', async () => {
    const root = await mount(buildHash({ name: 'resort', id: 'val-disere', day: 1 }));
    expect(block(root).textContent).toContain('< 5 %');
  });
  it('a missing file leaves one calm line, a broken one too', async () => {
    const store = sampleStore({ probability: async () => null });
    const root = await mount('#/resort/kiroro', store);
    const b = block(root);
    expect(b.querySelector('.ensemble-host')?.textContent).toBe(NO_ENSEMBLE_TEXT);
    expect(b.querySelector('table')).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const root2 = await mount('#/resort/kiroro', sampleStore({ probability: async () => { throw new Error('x'); } }));
    warn.mockRestore();
    expect(block(root2).querySelector('.ensemble-host')?.textContent).toBe(NO_ENSEMBLE_TEXT);
  });
});

describe('the "outside the plausible range" cue on the page', () => {
  it('appears on the odd sample day (tomorrow) and not on a day that agrees (today)', async () => {
    const cue = async (day: number) => block(await mount(buildHash({ name: 'resort', id: 'kiroro', day }))).querySelector('.ensemble-cue')?.textContent ?? '';
    expect(await cue(1)).toMatch(/^The detailed model\u2019s 14 cm is outside the ensemble\u2019s plausible range \(\d+\u2013\d+ cm\)\. Treat this day as uncertain\.$/);
    expect(await cue(0)).toBe('');
  });
});

describe('what the block must not look like or say', () => {
  const resort = sampleResort('kiroro');
  const body = () => renderEnsembleBody(sampleProbability('kiroro'), resort.days.find((d) => d.kind === 'today')!);
  it('has no score-scale classes, inline colours, charts or bars', () => {
    const el = createEnsembleSection({ probability: Promise.resolve(sampleProbability('kiroro')) }).el;
    el.append(body());
    const all = [el, ...el.querySelectorAll('*')];
    for (const n of all) {
      expect(n.getAttribute('class') ?? '', n.tagName).not.toMatch(/score|chip|step|swatch|legend|bar/i);
      expect(n.hasAttribute('style')).toBe(false);
    }
    expect(el.querySelector('svg, canvas, meter, progress')).toBeNull();
  });
  it('avoids the words safe, risk, danger, guarantee, will', () => {
    const real = [sampleProbability('kiroro'), sampleProbability('val-disere')];
    for (const f of real) {
      for (const day of resort.days.filter((d) => d.kind !== 'past')) {
        const text = renderEnsembleBody(f, day).textContent ?? '';
        expect(text).not.toMatch(/\b(safe|safely|safety|risks?|risky|danger(ous)?|guarantee[ds]?|will)\b/i);
      }
    }
    const section = createEnsembleSection({ probability: Promise.resolve(null) }).el.textContent ?? '';
    expect(section).not.toMatch(/\b(safe|risk|danger|guarantee|will)\b/i);
    expect(rawProbability('kiroro')).toBeDefined();
  });
});

describe('the about page', () => {
  it('explains the ensemble block, its definition and its limits', async () => {
    const t = (await mount('#/about')).textContent ?? '';
    expect(t).toContain('Chance of fresh snow (ensemble)');
    expect(t).toContain('15 cm or more of new snow in the 24 hours to 09:00 local');
    expect(t).toContain('not calibrated probabilities');
  });
});

describe('the home tag', () => {
  it('shows "Powder-day chance" on rows where the mid-band chance is 5 % or more, for the picked day', async () => {
    const root = await mount('#/');
    const tags = (r: HTMLElement) => [...r.querySelectorAll('.rank-item')].filter((li) => li.querySelector('.rank-ensemble')).map((li) => (li as HTMLElement).dataset.resortId);
    expect(tags(root).length).toBeGreaterThan(0);
    for (const t of root.querySelectorAll('.rank-ensemble')) expect(t.textContent).toMatch(/^Powder-day chance: (\d+|> 95) %$/);
    expect(root.querySelector('.ensemble-legend')?.hasAttribute('hidden')).toBe(false);
    // Day 3 of the sample is "< 5 %" everywhere for kiroro.
    const later = await mount('#/?day=+2');
    const kiroro = later.querySelector('[data-resort-id="kiroro"]') as HTMLElement;
    expect(kiroro.querySelector('.rank-ensemble')).toBeNull();
    // No sorting by it: same order with or without the index.
    const order = (r: HTMLElement) => [...r.querySelectorAll('.rank-item')].map((li) => (li as HTMLElement).dataset.resortId);
    const without = await mount('#/', sampleStore({ probabilityIndex: async () => null }));
    expect(order(without)).toEqual(order(await mount('#/')));
  });
  it('with no index: no tag, no legend line, nothing breaks', async () => {
    const store = sampleStore({ probabilityIndex: async () => null });
    const root = await mount('#/', store);
    expect(root.querySelector('.rank-ensemble')).toBeNull();
    expect(root.querySelector('.ensemble-legend')?.hasAttribute('hidden')).toBe(true);
    expect(root.querySelectorAll('.rank-item')).toHaveLength(4);
  });
});
