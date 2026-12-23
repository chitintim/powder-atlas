/** #/model: how the score works, drawn from data/model.json so the page cannot drift from the code. */
import '../styles/model.css';
import type { ModelSection } from '../lib/router';
import { loadModel, type ChartLine, type ModelExample, type DensityRule, type ModelComponent, type ModelFile, type ModelParameter, type Point } from '../data/modelFile';
import { DataValidationError } from '../data/validate';
import type { FetchLike } from '../data/load';
import { anchorWords, chartGeometry, CHART_H, CHART_W, type ChartGeometry } from '../lib/modelChart';
import { localiseText } from '../lib/units';
import { h, s } from '../ui/dom';
import { loadFailed } from '../ui/noData';
import { jumpLink } from '../ui/jump';
import { helpTerm } from '../ui/help';
import { REPO_URL } from '../config/sources';
import { MODEL_TITLE } from './titles';
import type { View } from './types';

export const MODEL_SPEC_URL = `${REPO_URL}/blob/main/docs/design/02_powder_quality_model.md`;
export const DENSITY_EVAL_URL = `${REPO_URL}/blob/main/docs/evaluation/03_density_model.md`;
export const NOT_PUBLISHED = 'The model description has not been published with this build';
export const STANDING_LINE = 'Powder quality for skiing. Not a safety rating. Not lift status.';
export const HEURISTIC_BADGE = 'Rule of thumb, not yet tuned against observations';
export const SAMPLE_NOTE = import.meta.env.DEV ? 'Sample model description for development, not the published model.' : '';

const DASHES: (string | null)[] = [null, '7 4', '2 3', '10 3 2 3'];
const DASH_WORDS = ['solid line', 'dashed line', 'dotted line', 'dash-dot line'];

const link = (href: string, label: string) => h('a', { href, rel: 'noopener', target: '_blank' }, label);

export function isHeuristic(basis: string): boolean {
  return basis.toUpperCase() === 'HEURISTIC';
}

/** "Rule of thumb, not yet tuned against observations" or "From the literature: {source}". */
export function badgeText(c: { basis: string; source: string | null }): string {
  if (isHeuristic(c.basis)) return HEURISTIC_BADGE;
  if (c.basis.toLowerCase() === 'literature') return c.source ? `From the literature: ${c.source}` : 'From the literature';
  return c.basis ? `Basis: ${c.basis}${c.source ? `, ${c.source}` : ''}` : 'Basis not stated';
}

export function badge(c: { basis: string; source: string | null }): HTMLElement {
  return h('p', { class: `mdl-badge${isHeuristic(c.basis) ? ' is-heuristic' : ''}` }, badgeText(c));
}

export function basisLabel(basis: string): string {
  const b = basis.toLowerCase();
  return b === 'heuristic' ? 'Rule of thumb' : b === 'literature' ? 'Literature' : b === 'definition' ? 'Definition' : basis || 'Not stated';
}

export function countLine(params: readonly ModelParameter[]): string {
  const n = params.filter((p) => isHeuristic(p.basis)).length;
  return `${n} of ${params.length} parameters are rules of thumb.`;
}

/** The chart as SVG. Neutral text colour, anchors as dots, no colour-only meaning. */
export function lineChart(lines: readonly ChartLine[], anchors: readonly Point[], opts: { xLabel: string; yLabel: string; yFixed: [number, number] | null; ariaLabel: string }): SVGSVGElement {
  const g: ChartGeometry = chartGeometry(lines, anchors, opts.yFixed);
  const svg = s('svg', { class: 'mdl-chart', viewBox: `0 0 ${CHART_W} ${CHART_H}`, width: CHART_W, height: CHART_H, role: 'img', 'aria-label': opts.ariaLabel });
  for (const t of g.yTicks) {
    svg.append(s('line', { x1: g.plot.left, x2: g.plot.right, y1: t.pos, y2: t.pos, class: 'mdl-grid' }), s('text', { x: g.plot.left - 6, y: t.pos + 3.5, class: 'mdl-tick', 'text-anchor': 'end' }, t.label));
  }
  for (const t of g.xTicks) {
    svg.append(s('line', { x1: t.pos, x2: t.pos, y1: g.plot.bottom, y2: g.plot.bottom + 4, class: 'mdl-axis' }), s('text', { x: t.pos, y: g.plot.bottom + 16, class: 'mdl-tick', 'text-anchor': 'middle' }, t.label));
  }
  svg.append(
    s('line', { x1: g.plot.left, x2: g.plot.right, y1: g.plot.bottom, y2: g.plot.bottom, class: 'mdl-axis' }),
    s('line', { x1: g.plot.left, x2: g.plot.left, y1: g.plot.top, y2: g.plot.bottom, class: 'mdl-axis' }),
    s('text', { x: (g.plot.left + g.plot.right) / 2, y: CHART_H - 6, class: 'mdl-axis-title', 'text-anchor': 'middle' }, opts.xLabel),
    s('text', { x: 4, y: g.plot.top - 2, class: 'mdl-axis-title' }, opts.yLabel),
  );
  g.paths.forEach((d, i) => svg.append(s('path', { d, class: 'mdl-line', 'stroke-dasharray': DASHES[i % DASHES.length] ?? null })));
  for (const d of g.dots) svg.append(s('circle', { cx: d.x, cy: d.y, r: 3.5, class: 'mdl-dot' }));
  return svg;
}

const unitText = (c: ModelComponent): string => c.input?.unit ?? '';

export function componentAriaLabel(c: ModelComponent): string {
  const pts = c.anchors.length > 0 ? c.anchors : (c.curve ?? []);
  const input = c.input ? `${c.input.name}${c.input.unit ? ` in ${c.input.unit}` : ''}` : 'the input';
  return `${c.label}: how the part changes with ${input}, from 0 to 1. ${pts.length > 0 ? `Values: ${anchorWords(pts, unitText(c))}.` : ''} The same numbers are in the table below the chart.`;
}

function pointsTable(c: ModelComponent): HTMLElement {
  const pts = c.anchors.length > 0 ? c.anchors : (c.curve ?? []);
  const inputName = c.input ? `${c.input.name}${c.input.unit ? ` (${c.input.unit})` : ''}` : 'Input';
  return h(
    'details',
    { class: 'mdl-details' },
    h('summary', null, c.anchors.length > 0 ? 'Show the anchor points as a table' : 'Show the curve points as a table'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
      h('caption', null, `${c.label}: ${c.anchors.length > 0 ? 'anchor points' : 'points on the curve'}`),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, inputName), h('th', { scope: 'col' }, 'Part value (0 to 1)'))),
      h('tbody', null, pts.map((p) => h('tr', null, h('td', null, String(Math.round(p[0] * 100) / 100)), h('td', null, String(Math.round(p[1] * 1000) / 1000))))),
    )),
  );
}

function casesTable(c: ModelComponent): HTMLElement {
  return h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
    h('caption', null, `${c.label}: value by case`),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'When'), h('th', { scope: 'col' }, 'Part value (0 to 1)'))),
    h('tbody', null, (c.cases ?? []).map((k) => h('tr', null, h('td', null, k.when), h('td', null, String(Math.round(k.value * 1000) / 1000))))),
  ));
}

export function componentCard(c: ModelComponent, index: number): HTMLElement {
  const id = `mdl-c-${c.key}`;
  const body: (HTMLElement | null)[] = [];
  if (c.curve) {
    body.push(
      h('figure', { class: 'mdl-figure' }, lineChart([{ label: c.label, points: c.curve }], c.anchors, {
        xLabel: c.input ? `${c.input.name}${c.input.unit ? ` (${c.input.unit})` : ''}` : 'Input',
        yLabel: 'Part value',
        yFixed: [0, 1],
        ariaLabel: componentAriaLabel(c),
      })),
      pointsTable(c),
    );
  } else if (c.cases) {
    body.push(casesTable(c));
  }
  return h('article', { class: 'mdl-card', 'aria-labelledby': id, 'data-component': c.key },
    h('h3', { id }, `${index + 1}. ${c.label}`),
    c.oneLine ? h('p', null, c.oneLine) : null,
    badge(c),
    ...body,
  );
}

function legend(lines: readonly ChartLine[], against: readonly string[]): HTMLElement {
  return h('ul', { class: 'mdl-legend' }, lines.map((l, i) => {
    const swatch = s('svg', { width: 36, height: 8, viewBox: '0 0 36 8', 'aria-hidden': 'true' }, s('line', { x1: 0, x2: 36, y1: 4, y2: 4, class: 'mdl-line', 'stroke-dasharray': DASHES[i % DASHES.length] ?? null }));
    return h('li', null, swatch, ` ${l.label} (${DASH_WORDS[i % DASH_WORDS.length]})${against[i] ? `, against ${against[i]}` : ''}`);
  }));
}

export const NOT_COMPARABLE = 'The lines are not directly comparable point for point: Kuchera is drawn against a different temperature.';

/** One chart for all the rules: a line per rule, or per series inside a rule. */
export function densityChart(rules: readonly DensityRule[]): HTMLElement | null {
  const items = rules.flatMap((r) => r.lines.map((l) => ({ line: { label: !l.label || l.label === r.label ? r.label : `${r.label}, ${l.label}`, points: l.points }, x: r.xAxis })));
  if (items.length === 0) return null;
  const lines = items.map((i) => i.line);
  const against = items.map((i) => i.x);
  const axes = [...new Set(against.filter((x) => x !== ''))];
  const differ = axes.length > 1;
  const xLabel = axes.length === 1 ? (axes[0] as string) : axes.length > 1 ? 'Temperature (°C), defined per rule: see the legend' : 'Temperature (°C)';
  const aria = `New-snow density in kg/m³ against temperature, one line per rule: ${items.map(({ line, x }) => {
    const a = line.points[0] as Point;
    const b = line.points[line.points.length - 1] as Point;
    return `${line.label}${x ? `, against ${x}` : ''}, from ${Math.round(a[1])} at ${Math.round(a[0])} degrees to ${Math.round(b[1])} at ${Math.round(b[0])} degrees`;
  }).join('; ')}.${differ ? ` ${NOT_COMPARABLE}` : ''}`;
  return h('figure', { class: 'mdl-figure mdl-density' },
    lineChart(lines, [], { xLabel, yLabel: 'New-snow density (kg/m³)', yFixed: null, ariaLabel: aria }),
    legend(lines, against),
    differ ? h('p', { class: 'small mdl-incomparable' }, NOT_COMPARABLE) : null,
  );
}

function parametersTable(params: readonly ModelParameter[], ruleFirst: boolean): HTMLElement {
  const rows = ruleFirst ? [...params.filter((p) => isHeuristic(p.basis)), ...params.filter((p) => !isHeuristic(p.basis))] : [...params];
  return h('div', { class: 'table-wrap' }, h('table', { class: 'data-table mdl-params' },
    h('caption', null, ruleFirst ? 'Parameters, rules of thumb first' : 'Parameters, in the order of the file'),
    h('thead', null, h('tr', null, ['Name', 'Value', 'Basis', 'Source', 'What it does'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', null, rows.map((p) => h('tr', null,
      h('th', { scope: 'row' }, p.name),
      h('td', null, p.unit ? `${p.value} ${p.unit}` : p.value),
      h('td', null, basisLabel(p.basis)),
      h('td', null, p.source ?? 'none'),
      h('td', null, p.whatItDoes),
    ))),
  ));
}

function glossaryList(items: readonly { label: string; meaning: string }[]): HTMLElement {
  return h('dl', { class: 'mdl-gloss' }, items.map((i) => h('div', null, h('dt', null, i.label), h('dd', null, i.meaning))));
}

function section(id: string, title: string, ...children: (HTMLElement | null | false)[]): HTMLElement {
  return h('section', { 'aria-labelledby': id, class: 'mdl-section' }, h('h2', { id }, title), ...children);
}

function exampleBlock(ex: ModelExample, m: ModelFile): HTMLElement {
  const label = (k: string) => m.components.find((c) => c.key === k)?.label ?? k;
  return h('div', { class: 'mdl-example' },
    h('h3', null, 'A worked example'),
    h('p', null, ex.description),
    ex.parts.length > 0
      ? h('p', null, `${ex.parts.map((p) => `${label(p.key)} ${p.value}`).join(' × ')}${ex.score !== null ? ` × 100 = ${ex.score}` : ''}`)
      : null,
  );
}

export { MODEL_TITLE };
/** The id of the "Is it any good?" section: other pages link to it. */
export const GOOD_ID = 'mdl-good';
/** The id of the plain "What this can't tell you" block inside it. */
export const LIMITS_ID = 'mdl-limits';

/** Every distinct source named by the model file, in the order first met. */
export function sourceList(m: ModelFile): string[] {
  const out: string[] = [];
  const add = (x: string | null | undefined): void => {
    const t = (x ?? '').trim();
    if (t !== '' && t.toLowerCase() !== 'none' && !out.includes(t)) out.push(t);
  };
  m.components.forEach((c) => add(c.source));
  m.densityRules.forEach((r) => add(r.source));
  m.parameters.forEach((p) => add(p.source));
  return out;
}

function pageHead(): HTMLElement {
  return h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'The numbers behind the score'), h('h1', { id: 'page-heading', tabindex: '-1' }, MODEL_TITLE));
}

/** The plain opening: what the score does well and what it cannot tell you. Every claim here is stated in the file or counted from it. */
function goodSection(m: ModelFile): HTMLElement {
  const rules = m.parameters.filter((p) => isHeuristic(p.basis)).length;
  return section(GOOD_ID, 'Is it any good?',
    h('p', null, 'Short answer: it is a careful guess about the snow surface, not a measurement. The score has never been checked against how skiing actually felt, and its weakest part is the estimate of new-snow density. Use it to compare days and places. It is not a way to judge the mountain.'),
    h('h3', null, 'What it does well'),
    h('ul', null,
      h('li', null, 'It shows its working. Every number inside the score is listed on this page, with its source, or marked as a rule of thumb.'),
      h('li', null, 'One weak part drags the score down. A deep day with a rain crust does not score well.'),
      h('li', null, 'It says how sure it is, and that drops for days further ahead or when two weather models disagree.'),
      h('li', null, 'It marks its guesses. ', rules > 0 ? `${rules} of ${m.parameters.length} numbers inside it are rules of thumb that have not yet been tuned against observations.` : 'Numbers that are only rules of thumb carry that label.'),
    ),
    h('h3', { id: LIMITS_ID }, 'What this can\u2019t tell you'),
    h('ul', null,
      h('li', null, 'Whether the score is right. It has never been checked against how skiing actually felt.'),
      h('li', null, 'It does not know how many people have skied the snow already, or which lifts and runs are open.'),
      h('li', null, 'It does not know how much snow lies on the ground in total. Where we show base depth, it is evidence about cover, never an amount of powder.'),
      h('li', null, 'It is not an avalanche forecast and it never tells you whether to go. Read the official bulletin where there is one.'),
      h('li', null, 'It works from weather-model data, not from people on the mountain. It can be wrong, most of all several days ahead.'),
      m.limits.map((l) => h('li', null, localiseText(l))),
    ),
    m.knownWeakness
      ? h('div', { class: 'mdl-note', role: 'note' },
          h('p', null, h('strong', null, 'The weakest part: new-snow density. '), localiseText(m.knownWeakness)),
          h('p', null, 'Details: ', link(DENSITY_EVAL_URL, 'the density model evaluation'), '.'))
      : null,
  );
}

export function renderModel(m: ModelFile, sample: boolean): HTMLElement {
  const paramsHost = h('div', null);
  let ruleFirst = true;
  const toggle = h('button', { type: 'button', class: 'mdl-toggle', 'aria-pressed': 'true' }, 'Rules of thumb first');
  const drawParams = (): void => {
    paramsHost.replaceChildren(parametersTable(m.parameters, ruleFirst));
    toggle.setAttribute('aria-pressed', String(ruleFirst));
  };
  toggle.addEventListener('click', () => {
    ruleFirst = !ruleFirst;
    drawParams();
  });
  drawParams();
  const dChart = densityChart(m.densityRules);
  const sources = sourceList(m);

  const page = h('div', { class: 'model prose' },
    pageHead(),
    sample && SAMPLE_NOTE ? h('p', { class: 'sample-banner', role: 'note' }, SAMPLE_NOTE) : null,
    h('p', { class: 'lede' }, 'How the powder score is worked out, with all the numbers. The plain part comes first. The full tables are further down, folded away.'),
    goodSection(m),
    section('mdl-formula', 'How the score is built',
      h('p', null, 'In words: each of the ', helpTerm('score-parts', 'six parts'), ' is a number from 0 to 1. The score is their product times 100, rounded.'),
      m.formula ? h('p', { class: 'mdl-formula' }, h('code', null, m.formula)) : null,
      h('p', null, 'It is a product, not an average, so one weak part cannot be averaged away. Lots of snow cannot make up for a rain crust: if one part is near 0, the score is near 0.'),
      m.example ? exampleBlock(m.example, m) : null,
      h('ol', { class: 'mdl-parts' }, m.components.map((c) => h('li', null, h('strong', null, c.label), c.oneLine ? `: ${c.oneLine}` : ''))),
    ),
    section('mdl-parts', 'The six parts',
      h('div', { class: 'mdl-cards' }, m.components.map((c, i) => componentCard(c, i))),
    ),
    section('mdl-density', 'New-snow density',
      h('p', null, 'The density of new snow decides how light it feels. It is an ', helpTerm('estimate'), ' made by the rules below; no single rule is trusted alone.'),
      h('ul', { class: 'mdl-rules' }, m.densityRules.map((r) => h('li', null,
        h('strong', null, r.label),
        r.formulaText ? h('code', { class: 'mdl-code' }, r.formulaText) : null,
        r.xAxis ? h('span', { class: 'small' }, `Curve drawn against: ${r.xAxis}. `) : null,
        r.inputs.length > 0 ? h('span', { class: 'small' }, `Inputs: ${r.inputs.join(', ')}. `) : null,
        h('span', { class: 'small' }, r.source ? `Source: ${r.source}.` : 'Source: not stated.'),
      ))),
      dChart,
      m.combination ? h('p', null, h('strong', null, 'How they are combined: '), m.combination) : null,
    ),
    m.classes.length + m.flags.length > 0
      ? section('mdl-gloss', 'Classes and flags',
          m.classes.length > 0 ? h('h3', null, 'Classes') : null, m.classes.length > 0 ? glossaryList(m.classes) : null,
          m.flags.length > 0 ? h('h3', null, 'Flags') : null, m.flags.length > 0 ? glossaryList(m.flags) : null)
      : null,
    section('mdl-params', 'The full numbers',
      h('p', { class: 'mdl-count', role: 'status' }, countLine(m.parameters)),
      m.parameters.length > 0
        ? h('details', { class: 'mdl-details mdl-params-details' },
            h('summary', null, `Show all ${m.parameters.length} numbers`),
            toggle,
            paramsHost)
        : null,
    ),
    section('mdl-sources', 'Sources',
      sources.length > 0 ? h('ul', { class: 'mdl-sources' }, sources.map((x) => h('li', null, x))) : h('p', null, 'The file names no sources.'),
      h('p', null, 'The model is written down in full in ', link(MODEL_SPEC_URL, 'the model specification'), '.'),
    ),
    h('p', { class: 'mdl-standing' }, STANDING_LINE),
  );
  // A list of the sections under the opening line: the page is long.
  const contents = h('nav', { class: 'mdl-contents', 'aria-label': 'On this page' },
    h('ul', null, [...page.querySelectorAll<HTMLElement>('.mdl-section > h2')].map((x) => h('li', null, jumpLink(x.id, x.textContent ?? '')))));
  page.querySelector('.lede')?.after(contents);
  return page;
}

export function renderModelMissing(): HTMLElement {
  return h('div', { class: 'model prose' },
    pageHead(),
    h('p', { role: 'status' }, `${NOT_PUBLISHED}.`),
    h('p', null, 'The model is written down in the project: ', link(MODEL_SPEC_URL, 'the model specification'), '.'),
    h('p', { class: 'mdl-standing' }, STANDING_LINE),
  );
}

export interface ModelViewOptions {
  fetchFn?: FetchLike;
  allowSample?: boolean;
  /** Open at "Is it any good?" or "What this can't tell you" (a link from More or a resort page). */
  section?: ModelSection;
}

const SECTION_IDS: Record<ModelSection, string> = { good: GOOD_ID, limits: LIMITS_ID };

/** Moves focus and the page to a section's heading. */
function openAt(root: HTMLElement, id: string): void {
  const target = root.querySelector<HTMLElement>(`#${id}`);
  if (!target) return;
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: 'start' });
}

export function createModelView(opts: ModelViewOptions = {}): View {
  const holder = h('div', { class: 'model prose' }, pageHead(), h('p', { role: 'status' }, 'Loading the model description…'));
  /** What is on screen now: the placeholder, then the page or the error. */
  let current: HTMLElement = holder;
  let destroyed = false;
  const swap = (el: HTMLElement): void => {
    if (destroyed) return;
    const hadFocus = current.contains(document.activeElement) || document.activeElement === document.body;
    current.replaceWith(el);
    current = el;
    if (!hadFocus) return;
    if (opts.section && current.querySelector(`#${SECTION_IDS[opts.section]}`)) openAt(current, SECTION_IDS[opts.section]);
    else current.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
  };
  const load = (): Promise<void> =>
    (opts.allowSample === undefined ? loadModel(opts.fetchFn) : loadModel(opts.fetchFn, opts.allowSample))
      .then((loaded) => swap(loaded ? renderModel(loaded.model, loaded.sample) : renderModelMissing()))
      .catch((e: unknown) => {
        const detail = e instanceof DataValidationError ? `The model description is malformed. ${e.message}` : 'The model description could not load. Check your connection.';
        const retry = (): void => {
          current.querySelector<HTMLElement>('#page-heading')?.focus({ preventScroll: true });
          void load();
        };
        swap(h('div', { class: 'model prose' }, h('h1', { id: 'page-heading', tabindex: '-1' }, MODEL_TITLE), loadFailed(detail, retry)));
      });
  const ready = load();
  return { el: holder, title: MODEL_TITLE, ready, destroy: () => { destroyed = true; } };
}
