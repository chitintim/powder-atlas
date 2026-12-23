/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { SCORE_STEPS, contrastRatio, tileNeedsEdge } from '../lib/scoreScale';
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

/*
 * Telling colours apart. The measure is CIEDE2000 (Sharma, Wu and Dalal, "The CIEDE2000 color-difference formula",
 * Color Research & Application 30, 2005). Dichromacy is simulated with the severity 1.0 matrices of Machado,
 * Oliveira and Fernandes, "A physiologically-based model for simulation of color vision deficiency",
 * IEEE TVCG 15(6), 2009, applied to linear RGB.
 */
const VISIONS: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const linear = (v: number): number => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
function lab(colourHex: string, m: number[][]): Rgb {
  const c = hex(colourHex).map(linear);
  const [r, g, b] = m.map((row) => Math.min(1, Math.max(0, row.reduce((sum, k, i) => sum + k * (c[i] as number), 0)))) as Rgb;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function deltaE2000([l1, a1, b1]: Rgb, [l2, a2, b2]: Rgb): number {
  const rad = Math.PI / 180;
  const g = (c: number): number => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
  const gain = 1 + 0.5 * (1 - g((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
  const x1 = gain * a1;
  const x2 = gain * a2;
  const c1 = Math.hypot(x1, b1);
  const c2 = Math.hypot(x2, b2);
  const hue = (a: number, b: number): number => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const h1 = hue(x1, b1);
  const h2 = hue(x2, b2);
  let dh = c1 * c2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  let hm = h1 + h2;
  if (c1 * c2 !== 0) {
    if (Math.abs(h1 - h2) > 180) hm += hm < 360 ? 360 : -360;
    hm /= 2;
  }
  const lm = (l1 + l2) / 2;
  const cm = (c1 + c2) / 2;
  const t = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
  const dL = (l2 - l1) / (1 + (0.015 * (lm - 50) ** 2) / Math.sqrt(20 + (lm - 50) ** 2));
  const dC = (c2 - c1) / (1 + 0.045 * cm);
  const dH = (2 * Math.sqrt(c1 * c2) * Math.sin((dh * rad) / 2)) / (1 + 0.015 * cm * t);
  const rt = -Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad) * 2 * g(cm);
  return Math.sqrt(dL * dL + dC * dC + dH * dH + rt * dC * dH);
}

/*
 * Thresholds. A difference of about 2 is what people can just see side by side.
 * - Accent, wind and rain (lines, links, bars) from each other, and the score steps from each other: at least 8,
 *   four times that, under every kind of vision, because nothing but colour may separate neighbours in a chart.
 * - Accent, wind or rain from a score step: at least 10 with normal vision. Under simulated dichromacy at least
 *   3.5: still visible, and enough only because a score tile always prints its number and is never used as a line.
 */
const SEPARATE = 8;
const FROM_A_TILE = 10;
const FROM_A_TILE_SIMULATED = 3.5;

describe.each(themes)('%s colours are told apart', (name, t) => {
  const marks = ['--color-accent', '--color-wind', '--color-rain'].map((k) => [k, colour(t, k)] as const);
  const steps = SCORE_STEPS.map((st) => [st.id, st.fill] as const);
  it.each(Object.entries(VISIONS))('%s', (vision, m) => {
    const apart = (a: readonly [string, string], b: readonly [string, string], min: number): void => {
      expect(deltaE2000(lab(a[1], m), lab(b[1], m)), `${name} ${vision} ${a[0]} / ${b[0]}`).toBeGreaterThanOrEqual(min);
    };
    for (const group of [marks, steps]) group.forEach((a, i) => group.slice(i + 1).forEach((b) => apart(a, b, SEPARATE)));
    for (const a of marks) for (const b of steps) apart(a, b, vision === 'normal' ? FROM_A_TILE : FROM_A_TILE_SIMULATED);
  });
});

describe('the difference measure', () => {
  it('matches published CIEDE2000 test pairs', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3);
  });
});

describe.each(themes)('%s score tiles on a card', (name, t) => {
  it('every step has a boundary of at least 3:1: its own fill, or the control-border edge', () => {
    const card = colour(t, '--color-surface');
    const edge = colour(t, '--color-control-border');
    const table = SCORE_STEPS.map((st) => {
      const boundary = tileNeedsEdge(st, card) ? edge : st.fill;
      const r = contrastRatio(boundary, card);
      expect(r, st.id).toBeGreaterThanOrEqual(3);
      return `${name} tile ${st.id.padEnd(12)} fill ${contrastRatio(st.fill, card).toFixed(2)}  boundary ${r.toFixed(2)}${boundary === edge ? ' (edge)' : ''}`;
    });
    console.info(`\n${table.join('\n')}`);
    expect(SCORE_STEPS.filter((st) => tileNeedsEdge(st, card)).map((st) => st.id)).toEqual(name === 'light' ? ['poor', 'fair', 'good'] : ['exceptional']);
  });
  it('darker is better: each step is darker than the one before, and ink on the accent reads', () => {
    for (let i = 1; i < SCORE_STEPS.length; i++) {
      expect(lab((SCORE_STEPS[i] as (typeof SCORE_STEPS)[number]).fill, VISIONS.normal as number[][])[0]).toBeLessThan(
        lab((SCORE_STEPS[i - 1] as (typeof SCORE_STEPS)[number]).fill, VISIONS.normal as number[][])[0],
      );
    }
    expect(contrastRatio(colour(t, '--color-accent-contrast'), colour(t, '--color-accent'))).toBeGreaterThanOrEqual(4.5);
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
