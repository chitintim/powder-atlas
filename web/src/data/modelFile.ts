/**
 * data/model.json: the pipeline's own description of the score (curves, rules, parameters).
 * The validator is tolerant: extra fields are ignored and optional parts may be missing, but a
 * component curve with a value outside 0 to 1, or a missing components list, is rejected.
 */
import { DataValidationError } from './validate';
import { fetchJsonOrNull, SAMPLE_ALLOWED, type FetchLike } from './load';

export type Point = readonly [number, number];

export interface ModelCase {
  when: string;
  value: number;
}

export interface ModelComponent {
  key: string;
  label: string;
  oneLine: string;
  input: { name: string; unit: string } | null;
  /** The part as a function of one number, or null when it is a list of cases (or neither). */
  curve: Point[] | null;
  anchors: Point[];
  cases: ModelCase[] | null;
  /** As written in the file: "HEURISTIC", "literature", or anything else. */
  basis: string;
  source: string | null;
}

export interface ChartLine {
  label: string;
  points: Point[];
}

export interface DensityRule {
  key: string;
  label: string;
  /** What the x axis of this rule is, e.g. "air temperature (°C)"; empty when not stated. */
  xAxis: string;
  formulaText: string;
  inputs: string[];
  source: string | null;
  /** One line per series: a single curve is one unnamed series; several are named. Empty when the layout is not understood. */
  lines: ChartLine[];
}

export interface ModelParameter {
  name: string;
  value: string;
  unit: string;
  basis: string;
  source: string | null;
  whatItDoes: string;
}

export interface GlossaryItem {
  key: string;
  label: string;
  meaning: string;
}

export interface ModelExample {
  description: string;
  parts: { key: string; value: number }[];
  score: number | null;
}

export interface ModelFile {
  example: ModelExample | null;
  generatedAt: string | null;
  formula: string;
  components: ModelComponent[];
  densityRules: DensityRule[];
  combination: string;
  knownWeakness: string;
  parameters: ModelParameter[];
  classes: GlossaryItem[];
  flags: GlossaryItem[];
  limits: string[];
}

type Obj = Record<string, unknown>;

const fail = (path: string, detail: string): never => {
  throw new DataValidationError(path, detail);
};
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, path: string): Obj => (isObj(v) ? v : fail(path, 'expected an object'));
const list = (v: unknown, path: string): unknown[] => (Array.isArray(v) ? v : fail(path, 'expected a list'));
const text = (v: unknown, path: string): string => (typeof v === 'string' ? v : fail(path, 'expected text'));
const textOr = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);
const textOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const finite = (v: unknown, path: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : fail(path, 'expected a number'));

function point(v: unknown, path: string): Point {
  if (Array.isArray(v) && v.length >= 2) return [finite(v[0], `${path}[0]`), finite(v[1], `${path}[1]`)];
  if (isObj(v)) return [finite(v.x, `${path}.x`), finite(v.y, `${path}.y`)];
  return fail(path, 'expected a point [x, y]');
}

function points(v: unknown, path: string, unit01: boolean): Point[] {
  return list(v, path).map((p, i) => {
    const pt = point(p, `${path}[${i}]`);
    if (unit01 && (pt[1] < 0 || pt[1] > 1)) fail(`${path}[${i}]`, `expected a value from 0 to 1, got ${pt[1]}`);
    return pt;
  });
}

function textList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function component(v: unknown, path: string): ModelComponent {
  const c = obj(v, path);
  const inp = isObj(c.input) ? c.input : null;
  const curve = c.curve === undefined || c.curve === null ? null : points(c.curve, `${path}.curve`, true);
  if (curve && curve.length < 2) fail(`${path}.curve`, 'expected at least two points');
  const cases =
    c.cases === undefined || c.cases === null
      ? null
      : list(c.cases, `${path}.cases`).map((x, i) => {
          const o = obj(x, `${path}.cases[${i}]`);
          const value = finite(o.value, `${path}.cases[${i}].value`);
          if (value < 0 || value > 1) fail(`${path}.cases[${i}].value`, `expected a value from 0 to 1, got ${value}`);
          return { when: text(o.when, `${path}.cases[${i}].when`), value };
        });
  return {
    key: text(c.key, `${path}.key`),
    label: text(c.label, `${path}.label`),
    oneLine: textOr(c.one_line, ''),
    input: inp ? { name: textOr(inp.name, ''), unit: textOr(inp.unit, '') } : null,
    curve,
    anchors: c.anchors === undefined || c.anchors === null ? [] : points(c.anchors, `${path}.anchors`, true),
    cases,
    basis: textOr(c.basis, ''),
    source: textOrNull(c.source),
  };
}

/**
 * Density curves arrive as a list of {label, curve}, as [[x, y], ...], {series: [{label, points}]}, {series: {name: points}},
 * a bare {name: points} object, or a list of {label, points}. Anything else gives no lines.
 */
export function readLines(raw: unknown): ChartLine[] {
  const asPoints = (v: unknown): Point[] | null => {
    if (!Array.isArray(v)) return null;
    try {
      const pts = points(v, 'curve', false);
      return pts.length >= 2 ? pts : null;
    } catch {
      return null;
    }
  };
  const single = asPoints(raw);
  if (single) return [{ label: '', points: single }];
  const out: ChartLine[] = [];
  const fromEntries = (entries: [string, unknown][]): void => {
    for (const [name, v] of entries) {
      const pts = asPoints(v);
      if (pts) out.push({ label: name, points: pts });
    }
  };
  const fromList = (items: unknown[]): void => {
    items.forEach((it, i) => {
      if (!isObj(it)) return;
      const pts = asPoints(it.points ?? it.curve ?? it.values);
      if (pts) out.push({ label: textOr(it.label ?? it.name, `Series ${i + 1}`), points: pts });
    });
  };
  if (Array.isArray(raw)) fromList(raw);
  else if (isObj(raw)) {
    const s = raw.series;
    if (Array.isArray(s)) fromList(s);
    else if (isObj(s)) fromEntries(Object.entries(s));
    else fromEntries(Object.entries(raw));
  }
  return out;
}

/** A parameter value: a number, text, a flag, or a list such as [0, 0.5, 1]. */
export function paramValue(v: unknown): string {
  if (Array.isArray(v)) return v.map(paramValue).join(', ');
  if (typeof v === 'object' && v !== null) return Object.entries(v).map(([k, x]) => `${k}: ${paramValue(x)}`).join(', ');
  return String(v);
}

function glossary(v: unknown, path: string): GlossaryItem[] {
  if (v === undefined || v === null) return [];
  return list(v, path).map((x, i) => {
    const o = obj(x, `${path}[${i}]`);
    const key = text(o.key, `${path}[${i}].key`);
    return { key, label: textOr(o.label, key), meaning: textOr(o.meaning, '') };
  });
}

export function validateModel(raw: unknown): ModelFile {
  const root = obj(raw, '');
  const score = obj(root.score, 'score');
  const components = list(score.components, 'score.components').map((c, i) => component(c, `score.components[${i}]`));
  if (components.length === 0) fail('score.components', 'expected at least one component');
  const densityRules =
    root.density_rules === undefined || root.density_rules === null
      ? []
      : list(root.density_rules, 'density_rules').map((r, i): DensityRule => {
          const o = obj(r, `density_rules[${i}]`);
          return {
            key: text(o.key, `density_rules[${i}].key`),
            label: textOr(o.label, textOr(o.key, '')),
            xAxis: isObj(o.x_axis) ? `${textOr(o.x_axis.name, '')}${typeof o.x_axis.unit === 'string' && o.x_axis.unit ? ` (${o.x_axis.unit})` : ''}` : '',
            formulaText: textOr(o.formula_text, ''),
            inputs: textList(o.inputs),
            source: textOrNull(o.source),
            lines: readLines(o.curves ?? o.curve),
          };
        });
  const parameters =
    root.parameters === undefined || root.parameters === null
      ? []
      : list(root.parameters, 'parameters').map((p, i): ModelParameter => {
          const o = obj(p, `parameters[${i}]`);
          if (o.value === undefined || o.value === null) fail(`parameters[${i}].value`, 'expected a value');
          const value = paramValue(o.value);
          return {
            name: text(o.name, `parameters[${i}].name`),
            value,
            unit: textOr(o.unit, ''),
            basis: textOr(o.basis, ''),
            source: textOrNull(o.source),
            whatItDoes: textOr(o.what_it_does, ''),
          };
        });
  const ex = isObj(score.example) ? score.example : null;
  const example: ModelExample | null =
    ex && typeof ex.description === 'string'
      ? {
          description: ex.description,
          parts: isObj(ex.components) ? Object.entries(ex.components).filter((e): e is [string, number] => typeof e[1] === 'number') .map(([key, value]) => ({ key, value })) : [],
          score: typeof ex.score === 'number' ? ex.score : null,
        }
      : null;
  return {
    example,
    generatedAt: textOrNull(root.generated_at),
    formula: textOr(score.formula, ''),
    components,
    densityRules,
    combination: textOr(root.combination, ''),
    knownWeakness: textOr(root.known_weakness, ''),
    parameters,
    classes: glossary(root.classes, 'classes'),
    flags: glossary(root.flags, 'flags'),
    limits: textList(root.limits),
  };
}

export interface LoadedModel {
  model: ModelFile;
  /** True when the real file was missing and the development sample is shown. */
  sample: boolean;
}

/**
 * data/model.json, or null when it has not been published. In development only, a missing file
 * falls back to the bundled sample; a production build never does.
 */
export async function loadModel(fetchFn?: FetchLike, allowSample: boolean = SAMPLE_ALLOWED): Promise<LoadedModel | null> {
  const real = await fetchJsonOrNull('data/model.json', fetchFn);
  if (real !== null) return { model: validateModel(real), sample: false };
  if (!allowSample) return null;
  const sample = await fetchJsonOrNull('sample-data/model.json', fetchFn);
  return sample === null ? null : { model: validateModel(sample), sample: true };
}
