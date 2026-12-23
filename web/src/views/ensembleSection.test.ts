import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { rawProbability, sampleProbability, sampleProbabilityIndex, sampleResort, sampleStore } from '../testing/sampleFixtures';
import { validateProbabilityFile } from '../data/validate';
import { buildHash } from '../lib/router';
import { inTenWords, NO_ENSEMBLE_TEXT, PAST_DAY_TEXT } from '../lib/ensemble';
import { createEnsembleSection, powderSentence, renderEnsembleBody, tenths } from './ensembleSection';

// The resort page is its own chunk. Load it up front: its first import can take longer than the few ticks below, which
// made the first test here fail now and then.
import './resort';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  // The resort page is its own chunk: give it time to load and draw.
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 5));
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
/** An hour after a file's runs were fetched: the age at which the block shows its shares. */
const freshAt = (f: { fetched_at?: string | null; generated_at: string }) => Date.parse(f.fetched_at ?? f.generated_at) + 3_600_000;
const block = (root: HTMLElement) => root.querySelector('section.ensemble') as HTMLElement;

describe('ensemble block on the resort page', () => {
  it('forecast day: heading, three band rows, table in the file’s own strings, definition, model, verbatim caveat', async () => {
    const root = await mount(buildHash({ name: 'resort', id: 'kiroro', day: 1 }));
    const b = block(root);
    expect(b.querySelector('h2')?.textContent).toBe('Fresh snow across the forecast runs');
    const file = sampleProbability('kiroro');
    const day = file.days[1]!;
    const rows = [...b.querySelectorAll('.ensemble-rows li')].map((li) => li.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/^Upper mountain \(1181\sm\): typical \d+ cm, middle 8 in 10 runs \d+–\d+ cm$/);
    expect(rows[2]).toMatch(/^Lower mountain \(523\sm\): /);
    const cells = [...b.querySelectorAll('tbody tr:first-child td')].map((td) => td.textContent);
    const top = day.per_band[2]!.display;
    expect(top.p_ge_5cm).toBeDefined();
    const raw = day.per_band[2]!;
    expect(cells).toEqual([raw.p_ge_5cm, raw.p_ge_15cm, raw.p_ge_30cm, raw.p_rain, raw.p_powder_day].map(inTenWords));
    expect([...b.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual([
      'Height', 'Runs with 5 cm or more', 'Runs with 15 cm or more', 'Runs with 30 cm or more', 'Runs with rain at this height', 'Runs with a powder day',
    ]);
    expect(b.textContent).toContain('A powder day here means 15 cm or more of new snow in the 24 hours to 09:00 local, with a mean new-snow density of 110 kg/m3 or less and under 1 mm of rain at that height.');
    expect(b.textContent).toContain('51 forecast runs from ECMWF, about 25 km grid');
    expect(b.textContent).toContain('The score describes the snow surface from one detailed model run. This block shows how much the weather itself could differ.');
    const caveat = b.querySelector('.ensemble-caveat') as HTMLElement;
    // Plain words beside the figures, with the file's own note kept word for word with the numbers.
    expect(caveat.textContent).toContain('a share of those 51 runs, not a true chance');
    expect(caveat.textContent).toContain('big snowfalls are often under-forecast');
    expect(caveat.closest('[title], [hidden]')).toBeNull();
    // The only fold it sits in is the section itself.
    expect(caveat.closest('details')?.classList.contains('ensemble-fold')).toBe(true);
    expect(b.querySelector('details.ensemble-more .ensemble-note')?.textContent).toBe(file.notes[0]);
  });
  it('is placed after the avalanche section and before "Why this score"', async () => {
    const root = await mount('#/resort/kiroro');
    const ids = [...root.querySelectorAll('.block > section')].map((s) => s.getAttribute('aria-labelledby'));
    expect(ids.indexOf('ensemble-heading')).toBe(ids.indexOf('avalanche-heading') + 1);
    expect(ids.indexOf('why-heading')).toBe(ids.indexOf('ensemble-heading') + 1);
  });
  it('says it in plain words: "In N of 10 forecast runs, a powder day", with the numbers behind a disclosure', async () => {
    const b = block(await mount(buildHash({ name: 'resort', id: 'kiroro', day: 1 })));
    const lines = [...b.querySelectorAll('.ensemble-plain li')].map((li) => li.textContent ?? '');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Upper mountain \(1181\sm\): (\d in 10|All|Fewer than 1 in 10) forecast runs give a powder day\./);
    expect(b.querySelector('details.ensemble-more > summary')?.textContent).toBe('Show the numbers');
    expect(b.querySelector('details.ensemble-more')?.hasAttribute('open')).toBe(false);
  });
  it('changes with the selected day and says nothing for past days', async () => {
    const today = block(await mount('#/resort/kiroro')).querySelector('caption')?.textContent;
    const later = block(await mount(buildHash({ name: 'resort', id: 'kiroro', day: 2 }))).querySelector('caption')?.textContent;
    expect(today).toContain('Share of forecast runs');
    expect(later).not.toBe(today);
    const past = block(await mount(buildHash({ name: 'resort', id: 'kiroro', day: -1 })));
    expect(past.textContent).toContain(PAST_DAY_TEXT);
    expect(past.querySelector('table')).toBeNull();
  });
  it('words the table shares like the rest of the site, never as a percentage', async () => {
    const root = await mount(buildHash({ name: 'resort', id: 'val-disere', day: 1 }));
    expect(block(root).querySelector('table')?.textContent).toContain('fewer than 1 in 10');
    expect(block(root).querySelector('table')?.textContent).not.toContain('%');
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
    expect(await cue(1)).toMatch(/^The detailed model\u2019s 14\scm is outside the middle 8 in 10 forecast runs \(\d+\scm to \d+\scm\)\. Treat this day as uncertain\.$/);
    expect(await cue(0)).toBe('');
  });
});

describe('what the block must not look like or say', () => {
  const resort = sampleResort('kiroro');
  const body = () => renderEnsembleBody(sampleProbability('kiroro'), resort.days.find((d) => d.kind === 'today')!, freshAt(sampleProbability('kiroro')));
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
        const text = renderEnsembleBody(f, day, freshAt(f)).textContent ?? '';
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
    expect(t).toContain('Fresh snow across the forecast runs');
    expect(t.replaceAll('\u00a0', ' ')).toContain('15 cm or more of new snow in the 24 hours to 09:00 local');
    expect(t).toContain('not calibrated probabilities');
  });
});

describe('the home tag', () => {
  it('shows "powder day: N in 10 runs" on rows where the mid mountain has a fair share, for the picked day, and explains it', async () => {
    const root = await mount('#/');
    const tags = (r: HTMLElement) => [...r.querySelectorAll('.rank-item')].filter((li) => li.querySelector('.rank-ensemble')).map((li) => (li as HTMLElement).dataset.resortId);
    expect(tags(root).length).toBeGreaterThan(0);
    for (const t of root.querySelectorAll('.rank-ensemble')) expect(t.textContent).toMatch(/^powder day: (\d in 10|all) runs$/);
    expect(root.querySelector('.ensemble-legend')?.hasAttribute('hidden')).toBe(false);
    expect(root.querySelector('.ensemble-legend')?.textContent).toContain('not part of the score and the list is not sorted by it');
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

describe('wording, order and freshness of the block', () => {
  const resort = sampleResort('kiroro');
  const today = resort.days.find((d) => d.kind === 'today')!;
  it('puts the caveat above the table and never says a bare "chance" or "probability" (caveat note excepted)', () => {
    const body = renderEnsembleBody(sampleProbability('kiroro'), today, freshAt(sampleProbability('kiroro')));
    const caveat = body.querySelector('.ensemble-caveat') as HTMLElement;
    const table = body.querySelector('table') as HTMLElement;
    expect(caveat.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    caveat.remove();
    body.querySelector('.ensemble-note')?.remove();
    expect(body.textContent).not.toMatch(/\b(chance|probabilit\w*|plausible)\b/i);
  });
  it('shows when the run was fetched, from fetched_at, at view time, and warns when it is over 18 hours old', () => {
    const f = sampleProbability('kiroro');
    const fetched = Date.parse('2026-11-30T12:00:00Z');
    f.fetched_at = new Date(fetched).toISOString();
    const fresh = renderEnsembleBody(f, today, fetched + 3 * 3_600_000);
    expect(fresh.querySelector('.ensemble-fresh')?.textContent).toBe('Forecast runs fetched 3 hours ago.');
    expect(fresh.querySelector('.ensemble-stale')).toBeNull();
    const old = renderEnsembleBody(f, today, fetched + 30 * 3_600_000);
    expect(old.querySelector('.ensemble-fresh')?.textContent).toBe('Forecast runs fetched 30 hours ago.');
    expect(old.querySelector('.ensemble-stale')?.textContent).toMatch(/30 hours old/);
    // Old runs: no share and no range from them, open or closed.
    expect(old.querySelector('.ensemble-plain, table, .ensemble-more, .ensemble-cue')).toBeNull();
    expect(old.textContent).not.toMatch(/\d in 10|forecast runs give/);
  });
  it('the closed summary carries its caveat when fresh, and gives no share when the runs are old', async () => {
    const f = sampleProbability('kiroro');
    f.fetched_at = new Date(NOW - 3_600_000).toISOString();
    const summary = async () => block(await mount('#/resort/kiroro', sampleStore({ probability: async () => f }))).querySelector('summary .fold-sub')?.textContent ?? '';
    expect(await summary()).toMatch(/powder day.*\(a share of 51 runs, not a true chance\)\.$/i);
    f.fetched_at = new Date(NOW - 30 * 3_600_000).toISOString();
    expect(await summary()).toBe('Forecast runs: out of date.');
  });
  it('on the page the age follows the app clock', async () => {
    const f = sampleProbability('kiroro');
    f.fetched_at = '2026-11-29T05:00:00Z';
    const root = await mount('#/resort/kiroro', sampleStore({ probability: async () => f }));
    expect(block(root).querySelector('.ensemble-stale')?.textContent).toMatch(/hours old/);
  });
});

describe('a file whose first day is "forecast" (US resort in its local evening)', () => {
  it('validates and the block shows the days that exist; the day without a row says so, the block stays', async () => {
    const raw = rawProbability('kiroro') as { days: { kind: string; date: string }[] };
    const dropped = raw.days.shift()!;
    raw.days[0]!.kind = 'forecast';
    const file = validateProbabilityFile(raw);
    expect(file.days[0]?.kind).toBe('forecast');
    const root = await mount('#/resort/kiroro', sampleStore({ probability: async () => file }));
    expect(block(root).querySelector('.ensemble-host')?.textContent).toContain('No forecast runs for this day');
    expect(block(root).querySelector('h2')?.textContent).toBe('Fresh snow across the forecast runs');
    const later = await mount(buildHash({ name: 'resort', id: 'kiroro', day: 1 }), sampleStore({ probability: async () => file }));
    expect(block(later).querySelector('table')).not.toBeNull();
    expect(dropped.date < raw.days[0]!.date).toBe(true);
  });
});

describe('the home tag uses the index display string', () => {
  it('uses the raw share, rounded down, not the 5 % display string', async () => {
    const idx = sampleProbabilityIndex();
    const d = idx.resorts['kiroro']![0]!;
    d.p_powder_day = 0.41;
    d.display_p_powder_day = '30 %';
    const root = await mount('#/', sampleStore({ probabilityIndex: async () => idx }));
    const tag = root.querySelector('[data-resort-id="kiroro"] .rank-ensemble');
    expect(tag?.textContent).toBe('powder day: 4 in 10 runs');
  });
});

describe('plain sentences for the shares', () => {
  it('rounds to tenths and keeps the extremes honest', () => {
    expect([0, 0.04, 0.05, 0.37, 0.5, 0.96, 1].map(tenths)).toEqual([0, 0, 0, 3, 5, 9, 10]);
    expect(powderSentence({ p_powder_day: 0.4, p_rain: 0 })).toBe('4 in 10 forecast runs give a powder day.');
    expect(powderSentence({ p_powder_day: 0.01, p_rain: 0 })).toBe('Fewer than 1 in 10 forecast runs give a powder day.');
    expect(powderSentence({ p_powder_day: 0.2, p_rain: 0.3 })).toBe('2 in 10 forecast runs give a powder day. 3 in 10 have rain.');
  });
});
