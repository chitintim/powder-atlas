/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { SCORE_STEPS, contrastRatio } from '../lib/scoreScale';
import { readdirSync, readFileSync } from 'node:fs';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');
const components = read('./components.css');
const avalanche = read('./avalanche.css');
/** Every stylesheet in this folder, so a new one is policed without editing this list. */
const SHEETS = readdirSync(`${process.cwd()}/src/styles`).filter((f) => f.endsWith('.css')).sort();
const raw = read('./tokens.css');

type Tokens = Record<string, string>;

function decls(block: string): Tokens {
  const out: Tokens = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1] as string] = (m[2] as string).trim();
  return out;
}

const darkAt = raw.indexOf('@media (prefers-color-scheme: dark)');
const lightBlock = raw.slice(raw.indexOf(':root'), darkAt);
const darkBlock = raw.slice(darkAt, raw.indexOf('@media (min-width'));
const light = decls(lightBlock);
const dark = { ...light, ...decls(darkBlock) };

type Rgb = [number, number, number];
const hex = (h: string): Rgb => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, pctA: number): Rgb => [0, 1, 2].map((i) => (a[i] as number) * pctA + (b[i] as number) * (1 - pctA)) as Rgb;

/** Resolves a token to #rrggbb: follows var() aliases and computes color-mix() and rgba() over `under`. */
function colour(t: Tokens, name: string, under = '--color-surface'): string {
  const v = t[name] as string;
  if (!v) throw new Error(`no token ${name}`);
  if (v.startsWith('#')) return v;
  const alias = /^var\((--[\w-]+)\)$/.exec(v);
  if (alias) return colour(t, alias[1] as string, under);
  const cm = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/.exec(v);
  if (cm) return toHex(mix(hex(colour(t, cm[1] as string)), hex(colour(t, cm[3] as string)), Number(cm[2]) / 100));
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(v);
  if (rgba) return toHex(mix([Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], hex(colour(t, under)), Number(rgba[4])));
  throw new Error(`cannot resolve ${name}: ${v}`);
}

/** Accent mixed 88/12 with the text colour: the hover fill of a primary button. */
const hoverAccent = (t: Tokens): string => toHex(mix(hex(colour(t, '--color-accent')), hex(colour(t, '--color-text')), 0.88));

const TEXT_PAIRS: [string, string][] = [
  ['--color-text', '--color-bg'],
  ['--color-text', '--color-surface'],
  ['--color-text', '--color-tint'],
  ['--color-text', '--color-tint-strong'],
  ['--color-muted', '--color-bg'],
  ['--color-muted', '--color-surface'],
  ['--color-muted', '--color-tint'],
  ['--color-muted', '--color-tint-strong'],
  ['--color-accent', '--color-surface'],
  ['--color-accent', '--color-bg'],
  ['--color-accent', '--color-tint'],
  ['--color-accent-contrast', '--color-accent'],
  ['--color-warn-text', '--color-warn-bg'],
  ['--color-rain', '--color-surface'],
  ['--color-wind', '--color-surface'],
];
const BOUNDARIES: [string, string][] = [
  ['--color-control-border', '--color-surface'],
  ['--color-control-border', '--color-bg'],
  ['--color-control-border', '--color-tint'],
  ['--color-focus', '--color-surface'],
  ['--color-focus', '--color-bg'],
];

const themes: [string, Tokens][] = [
  ['light', light],
  ['dark', dark],
];

describe.each(themes)('%s tokens', (name, t) => {
  const c = (k: string) => colour(t, k);
  const table: string[] = [];
  it('text pairs reach 4.5:1', () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      const r = contrastRatio(c(fg), c(bg));
      table.push(`${name} text     ${fg.padEnd(24)} on ${bg.padEnd(20)} ${r.toFixed(2)}`);
      expect(r, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    const hover = contrastRatio(c('--color-accent-contrast'), hoverAccent(t));
    table.push(`${name} text     accent-contrast on hovered accent       ${hover.toFixed(2)}`);
    expect(hover).toBeGreaterThanOrEqual(4.5);
  });
  it('control boundaries and the focus ring reach 3:1 on surface, page and tint', () => {
    for (const [fg, bg] of BOUNDARIES) {
      const r = contrastRatio(c(fg), c(bg));
      table.push(`${name} boundary ${fg.padEnd(24)} on ${bg.padEnd(20)} ${r.toFixed(2)}`);
      expect(r, `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('every score fill keeps its text at 4.5:1 and its shape through the control outline', () => {
    for (const st of SCORE_STEPS) {
      const r = contrastRatio(st.ink, st.fill);
      table.push(`${name} score    ${st.id.padEnd(24)} ink on fill${' '.repeat(10)} ${r.toFixed(2)}`);
      expect(r).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(c('--color-control-border'), c('--color-surface'))).toBeGreaterThanOrEqual(3);
  });
  it('prints the generated contrast table', () => {
    console.info(`\ncontrast table (${name})\n${table.join('\n')}`);
    expect(table.length).toBeGreaterThan(20);
  });
  it('declares at most 14 colour tokens (excluding the score scale, shadows and derived tints)', () => {
    const own = Object.entries(t).filter(([k, v]) => k.startsWith('--color-') && /^#|^rgba\(/.test(v));
    expect(own.length).toBeLessThanOrEqual(14);
  });
});

/** The selector lists and bodies of every top-level rule in a stylesheet (at-rules are flattened). */
function rules(css: string): { selectors: string[]; body: string }[] {
  const out: { selectors: string[]; body: string }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    out.push({ selectors: (m[1] as string).split(',').map((x) => x.trim()), body: m[2] as string });
  }
  return out;
}

describe('component CSS', () => {
  it('controls that draw a boundary use the control token', () => {
    const all = [...rules(components), ...rules(avalanche)];
    for (const sel of ['.select', '.input', '.segmented', '.day-strip', '.tag', '.btn-quiet', '.chip-btn', '.avalanche .av-box']) {
      const r = all.find((x) => x.selectors.includes(sel) && /border(-color)?:/.test(x.body));
      expect(r, sel).toBeDefined();
      expect(r?.body, sel).toContain('--color-control-border');
    }
    expect(avalanche).toMatch(/\.av-aspects path\.is-flagged \{ fill: var\(--color-control-border\)/);
  });
  it('the danger grid cannot push the page wider than 320 px', () => {
    expect(avalanche).toMatch(/\.av-danger \{[^}]*grid-template-columns: minmax\(0, max-content\) minmax\(0, 1fr\)/);
    expect(avalanche).toMatch(/@media \(max-width: 30rem\) \{[^}]*\.av-danger \{ grid-template-columns: minmax\(0, 1fr\)/);
  });
  it('outdated data are greyed, never faded with opacity (opacity broke contrast)', () => {
    expect(SHEETS.length).toBeGreaterThan(10);
    for (const f of SHEETS) {
      expect(read(`./${f}`), f).not.toMatch(/opacity:\s*0?\.\d/);
    }
  });
});
