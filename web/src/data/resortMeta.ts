/**
 * meta/resorts.json: facts counted from marked runs on OpenStreetMap, and links to official pages.
 * Built by `python -m powder_atlas.meta`. Optional: the page must work without it.
 */
import { fetchJsonOrNull, type FetchLike } from './load';
import { DataValidationError } from './validate';

export const LINK_KINDS = ['official', 'snow_report', 'lifts', 'webcams', 'piste_map'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const LINK_LANGS = ['en', 'fr', 'ja'] as const;
export type LinkLang = (typeof LINK_LANGS)[number];
export const FACINGS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Facing = (typeof FACINGS)[number];

export interface ResortLink {
  kind: LinkKind;
  url: string;
  label: string;
  lang: LinkLang;
  /** The site refused our check script; the address is on the resort's own domain. */
  blocked: boolean;
}

export interface ResortFacts {
  base_m: number;
  top_m: number;
  vertical_m: number;
  lifts: { total: number; gondola: number; chairlift: number; drag: number; other: number };
  runs: { count: number; length_km: number; longest_km: number | null; longest_name: string | null };
  /** Shares 0 to 1 by mapped run length; null when no run is rated. */
  difficulty_share: { easy: number; intermediate: number; advanced: number; expert: number } | null;
  facing_share: Record<Facing, number> | null;
  facing_text: string | null;
  high_share: number | null;
  coverage: 'good' | 'sparse';
}

export interface ResortMeta {
  facts: ResortFacts;
  links: ResortLink[];
}

export interface ResortMetaFile {
  schema_version: 1;
  generated_on: string;
  links_checked_on: string;
  attribution: string;
  resorts: Record<string, ResortMeta>;
}

type Obj = Record<string, unknown>;

function fail(path: string, detail: string): never {
  throw new DataValidationError(path, detail);
}

function obj(v: unknown, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'expected an object');
  return v as Obj;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string' || v === '') fail(path, 'expected a non-empty string');
  return v;
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'expected a number');
  return v;
}

function share(v: unknown, path: string): number {
  const n = num(v, path);
  if (n < 0 || n > 1) fail(path, 'expected a share between 0 and 1');
  return n;
}

function orNull<T>(v: unknown, path: string, read: (v: unknown, path: string) => T): T | null {
  return v === null ? null : read(v, path);
}

function oneOf<T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) fail(path, `expected one of ${allowed.join(', ')}`);
  return v as T;
}

/** Reads an object with exactly these numeric keys. */
function numbers<K extends string>(v: unknown, path: string, keys: readonly K[], read: (v: unknown, path: string) => number = num): Record<K, number> {
  const o = obj(v, path);
  return Object.fromEntries(keys.map((k) => [k, read(o[k], `${path}.${k}`)])) as Record<K, number>;
}

function facts(v: unknown, path: string): ResortFacts {
  const o = obj(v, path);
  const runs = obj(o['runs'], `${path}.runs`);
  return {
    base_m: num(o['base_m'], `${path}.base_m`),
    top_m: num(o['top_m'], `${path}.top_m`),
    vertical_m: num(o['vertical_m'], `${path}.vertical_m`),
    lifts: numbers(o['lifts'], `${path}.lifts`, ['total', 'gondola', 'chairlift', 'drag', 'other']),
    runs: {
      count: num(runs['count'], `${path}.runs.count`),
      length_km: num(runs['length_km'], `${path}.runs.length_km`),
      longest_km: orNull(runs['longest_km'], `${path}.runs.longest_km`, num),
      longest_name: orNull(runs['longest_name'], `${path}.runs.longest_name`, str),
    },
    difficulty_share: orNull(o['difficulty_share'], `${path}.difficulty_share`, (d, p) => numbers(d, p, ['easy', 'intermediate', 'advanced', 'expert'], share)),
    facing_share: orNull(o['facing_share'], `${path}.facing_share`, (d, p) => numbers(d, p, FACINGS, share)),
    facing_text: orNull(o['facing_text'], `${path}.facing_text`, str),
    high_share: orNull(o['high_share'], `${path}.high_share`, share),
    coverage: oneOf(o['coverage'], `${path}.coverage`, ['good', 'sparse'] as const),
  };
}

function link(v: unknown, path: string): ResortLink {
  const o = obj(v, path);
  const url = str(o['url'], `${path}.url`);
  if (!url.startsWith('https://')) fail(`${path}.url`, 'expected an https address');
  return {
    kind: oneOf(o['kind'], `${path}.kind`, LINK_KINDS),
    url,
    label: str(o['label'], `${path}.label`),
    lang: oneOf(o['lang'], `${path}.lang`, LINK_LANGS),
    blocked: o['blocked'] === true,
  };
}

export function validateResortMeta(input: unknown): ResortMetaFile {
  const o = obj(input, '');
  if (o['schema_version'] !== 1) fail('schema_version', 'unknown format');
  const resorts: Record<string, ResortMeta> = {};
  for (const [id, v] of Object.entries(obj(o['resorts'], 'resorts'))) {
    const path = `resorts.${id}`;
    const entry = obj(v, path);
    const links = entry['links'];
    if (!Array.isArray(links)) fail(`${path}.links`, 'expected a list');
    resorts[id] = { facts: facts(entry['facts'], `${path}.facts`), links: links.map((l, i) => link(l, `${path}.links[${i}]`)) };
  }
  return {
    schema_version: 1,
    generated_on: str(o['generated_on'], 'generated_on'),
    links_checked_on: str(o['links_checked_on'], 'links_checked_on'),
    attribution: str(o['attribution'], 'attribution'),
    resorts,
  };
}

let cached: Promise<ResortMetaFile | null> | null = null;

/** The whole file, fetched once. Resolves to null when it is missing or broken; a failure is retried next time. */
export function loadResortMeta(fetchFn?: FetchLike): Promise<ResortMetaFile | null> {
  cached ??= fetchJsonOrNull('meta/resorts.json', fetchFn)
    .then((raw) => (raw === null ? null : validateResortMeta(raw)))
    .catch(() => null)
    .then((file) => {
      if (!file) cached = null;
      return file;
    });
  return cached;
}

/** Facts and links for one resort, or null when there are none. */
export async function resortMetaFor(id: string, fetchFn?: FetchLike): Promise<ResortMeta | null> {
  const file = await loadResortMeta(fetchFn);
  return file && Object.hasOwn(file.resorts, id) ? (file.resorts[id] ?? null) : null;
}
