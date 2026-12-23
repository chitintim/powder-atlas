import { describe, expect, it } from 'vitest';
import sample from '../../dev-data/sample-data/model.json';
import { validateModel, type ModelFile } from '../data/modelFile';
import type { FetchLike } from '../data/load';
import { GOOD_ID, LIMITS_ID, MODEL_TITLE, sourceList, badgeText, componentCard, countLine, createModelView, DENSITY_EVAL_URL, densityChart, HEURISTIC_BADGE, MODEL_SPEC_URL, NOT_COMPARABLE, NOT_PUBLISHED, renderModel, STANDING_LINE } from './model';

const model = (): ModelFile => validateModel(sample);
const respond = (status: number, body: string, type = 'application/json') => new Response(body, { status, headers: { 'content-type': type } });

describe('component cards', () => {
  it('draws a chart, anchors and a text alternative for a curve', () => {
    const c = model().components[0]!;
    const card = componentCard(c, 0);
    const svg = card.querySelector('svg.mdl-chart');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toContain('0.6 at 15 cm');
    expect(svg?.querySelectorAll('circle')).toHaveLength(3);
    expect(card.querySelector('details table')).not.toBeNull();
    expect(card.querySelector('.mdl-line')?.getAttribute('d')).toMatch(/^M/);
  });
  it('shows a table, no chart, for cases', () => {
    const card = componentCard(model().components[3]!, 3);
    expect(card.querySelector('svg')).toBeNull();
    expect(card.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(card.textContent).toContain('Light rain on snow');
  });
  it('badges by basis', () => {
    expect(badgeText({ basis: 'HEURISTIC', source: null })).toBe(HEURISTIC_BADGE);
    expect(badgeText({ basis: 'literature', source: 'Smith 2000' })).toBe('From the literature: Smith 2000');
    expect(componentCard(model().components[0]!, 0).textContent).toContain(HEURISTIC_BADGE);
    expect(componentCard(model().components[1]!, 1).textContent).toContain('From the literature: Example et al. 2000');
  });
});

describe('density chart', () => {
  it('draws one line per series and a text legend', () => {
    const fig = densityChart(model().densityRules)!;
    expect(fig.querySelectorAll('svg.mdl-chart path.mdl-line')).toHaveLength(4);
    expect(fig.querySelectorAll('.mdl-legend li')).toHaveLength(4);
    expect(fig.querySelector('.mdl-legend')?.textContent).toContain('solid line');
  });
  it('says when the rules use different x variables', () => {
    const same = densityChart(model().densityRules)!;
    expect(same.querySelector('.mdl-incomparable')).toBeNull();
    expect(same.querySelector('svg')?.getAttribute('aria-label')).not.toContain(NOT_COMPARABLE);
    const raw = JSON.parse(JSON.stringify(sample));
    raw.density_rules[0].x_axis = { name: 'warmest temperature in the column', unit: '°C' };
    const fig = densityChart(validateModel(raw).densityRules)!;
    expect(fig.querySelector('.mdl-incomparable')?.textContent).toBe(NOT_COMPARABLE);
    expect(fig.querySelector('svg')?.getAttribute('aria-label')).toContain(NOT_COMPARABLE);
    expect(fig.querySelector('.mdl-legend li')?.textContent).toContain('against warmest temperature in the column (°C)');
    expect(fig.querySelector('svg')?.textContent).toContain('see the legend');
  });
  it('handles the older curve layouts too', () => {
    const raw = JSON.parse(JSON.stringify(sample));
    const pts = [[-10, 80], [0, 120]];
    raw.density_rules = [
      { key: 'a', curve: pts },
      { key: 'b', curve: { series: [{ label: 'calm', points: pts }, { label: 'windy', points: pts }] } },
    ];
    const fig = densityChart(validateModel(raw).densityRules)!;
    expect(fig.querySelectorAll('path.mdl-line')).toHaveLength(3);
  });
  it('is null when no rule has a readable curve', () => {
    const raw = JSON.parse(JSON.stringify(sample));
    raw.density_rules = [{ key: 'a', curve: 'x' }];
    expect(densityChart(validateModel(raw).densityRules)).toBeNull();
  });
});

describe('model page', () => {
  const el = renderModel(model(), false);
  it('has the sections in order', () => {
    expect(Array.from(el.querySelectorAll('h1, h2')).map((x) => x.textContent)).toEqual(['The geeky stuff', 'Is it any good?', 'How the score is built', 'The six parts', 'New-snow density', 'Classes and flags', 'The full numbers', 'Sources']);
    expect(el.querySelectorAll('.mdl-card')).toHaveLength(6);
    expect(el.textContent).toContain(STANDING_LINE);
    expect(el.textContent).toContain('A worked example');
  });
  it('opens with "Is it any good?" right after the heading, with a stable id and the limits stated plainly', () => {
    expect(GOOD_ID).toBe('mdl-good');
    expect(MODEL_TITLE).toBe('The geeky stuff');
    const h2s = Array.from(el.querySelectorAll('h2'));
    expect(h2s[0]?.id).toBe(GOOD_ID);
    const sec = el.querySelector(`#${GOOD_ID}`)!.closest('section')!;
    expect(sec.querySelector(`#${LIMITS_ID}`)?.textContent).toContain('can\u2019t tell you');
    expect(sec.textContent).toContain('not an avalanche forecast');
    expect(sec.textContent).toContain('2 of 4 numbers inside it are rules of thumb');
    expect(sec.textContent).toContain('It does not know about grooming');
    expect(sec.textContent).toContain('did worse than a constant');
  });
  it('folds the full parameter table behind a disclosure and keeps every row', () => {
    const d = el.querySelector('details.mdl-params-details')!;
    expect(d.hasAttribute('open')).toBe(false);
    expect(d.querySelector('summary')?.textContent).toBe('Show all 4 numbers');
    expect(d.querySelectorAll('.mdl-params tbody tr')).toHaveLength(4);
  });
  it('lists each distinct source once and links the spec', () => {
    const items = Array.from(el.querySelectorAll('#mdl-sources')).length;
    expect(items).toBe(1);
    const list = sourceList(model());
    expect(new Set(list).size).toBe(list.length);
    expect(el.querySelector('section[aria-labelledby="mdl-sources"] a')?.getAttribute('href')).toBe(MODEL_SPEC_URL);
  });
  it('prints the parameter count line', () => {
    expect(el.querySelector('.mdl-count')?.textContent).toBe('2 of 4 parameters are rules of thumb.');
    expect(countLine([])).toBe('0 of 0 parameters are rules of thumb.');
  });
  it('lists rules of thumb first and the toggle restores file order', () => {
    const names = () => Array.from(el.querySelectorAll('.mdl-params tbody th')).map((x) => x.textContent);
    expect(names().slice(0, 2)).toEqual(['depth_half', 'wind_cut']);
    el.querySelector<HTMLButtonElement>('.mdl-toggle')!.click();
    expect(names()).toEqual(['depth_half', 'wind_cut', 'min_density', 'ratio_slope']);
    expect(el.querySelector('.mdl-toggle')?.getAttribute('aria-pressed')).toBe('false');
  });
  it('shows the known weakness plainly, with a link', () => {
    const note = el.querySelector('.mdl-note')!;
    expect(note.textContent).toContain('did worse than a constant');
    expect(note.querySelector('a')?.getAttribute('href')).toBe(DENSITY_EVAL_URL);
  });
  it('uses no alarming wording', () => {
    expect((el.textContent ?? '').replace(STANDING_LINE, '')).not.toMatch(/\b(safe|stable|danger|risk|slab|loaded|guarantee)/i);
  });
});

describe('createModelView', () => {
  it('shows the calm state when the file is missing', async () => {
    const f: FetchLike = async () => respond(404, 'no', 'text/plain');
    const v = createModelView({ fetchFn: f, allowSample: false });
    const root = document.createElement('div');
    root.append(v.el);
    await v.ready;
    expect(root.textContent).toContain(NOT_PUBLISHED);
    expect(root.querySelector('a')?.getAttribute('href')).toBe(MODEL_SPEC_URL);
    expect(root.textContent).not.toMatch(/Sample/);
  });
  it('renders the page when the file is there', async () => {
    const f: FetchLike = async () => respond(200, JSON.stringify(sample));
    const v = createModelView({ fetchFn: f, allowSample: false });
    const root = document.createElement('div');
    root.append(v.el);
    await v.ready;
    expect(root.querySelectorAll('.mdl-card')).toHaveLength(6);
  });
  it('says so when the file is malformed', async () => {
    const f: FetchLike = async () => respond(200, JSON.stringify({ score: {} }));
    const v = createModelView({ fetchFn: f, allowSample: false });
    const root = document.createElement('div');
    root.append(v.el);
    await v.ready;
    expect(root.querySelector('[role=alert]')?.textContent).toContain('malformed');
  });
  it('offers Try again when the file cannot load, and loads the page on the next try', async () => {
    let calls = 0;
    const f: FetchLike = async () => (++calls === 1 ? respond(500, 'no', 'text/plain') : respond(200, JSON.stringify(sample)));
    const v = createModelView({ fetchFn: f, allowSample: false });
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    root.append(v.el);
    await v.ready;
    (root.querySelector('.load-retry') as HTMLButtonElement).click();
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelectorAll('.mdl-card')).toHaveLength(6);
    expect(root.querySelector('[role=alert]')).toBeNull();
  });
  it('opens with a contents list that names every section', async () => {
    const v = createModelView({ fetchFn: async () => respond(200, JSON.stringify(sample)), allowSample: false });
    const root = document.createElement('div');
    root.append(v.el);
    await v.ready;
    const links = [...root.querySelectorAll('.mdl-contents a')].map((a) => a.textContent);
    expect(links.length).toBeGreaterThan(3);
    expect(links).toEqual([...root.querySelectorAll('.mdl-section > h2')].map((x) => x.textContent));
  });
});
