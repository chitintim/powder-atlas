/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { SCORE_STEPS, contrastRatio } from '../lib/scoreScale';
import { readFileSync } from 'node:fs';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');
const components = read('./components.css');
const raw = read('./tokens.css');

type Tokens = Record<string, string>;

function decls(block: string): Tokens {
  const out: Tokens = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1] as string] = (m[2] as string).trim();
  return out;
}

const darkAt = raw.indexOf('@media (prefers-color-scheme: dark)');
const lightBlock = raw.slice(raw.indexOf(':root'), darkAt);
const darkBlock = raw.slice(darkAt, raw.indexOf('@media (prefers-reduced-motion'));
const light = decls(lightBlock);
const dark = { ...light, ...decls(darkBlock) };

const themes: [string, Tokens][] = [
  ['light', light],
  ['dark', dark],
];

describe.each(themes)('%s tokens', (_name, t) => {
  const c = (k: string) => t[k] as string;
  it('text pairs reach 4.5:1', () => {
    const pairs: [string, string][] = [
      ['--color-text', '--color-bg'],
      ['--color-text', '--color-surface'],
      ['--color-muted', '--color-bg'],
      ['--color-muted', '--color-surface'],
      ['--color-accent', '--color-surface'],
      ['--color-accent', '--color-bg'],
      ['--color-accent-contrast', '--color-accent'],
      ['--color-warn-text', '--color-warn-bg'],
      ['--color-rain', '--color-surface'],
      ['--color-wind', '--color-surface'],
    ];
    for (const [fg, bg] of pairs) expect(contrastRatio(c(fg), c(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it('control and chip boundaries reach 3:1 on surface and page', () => {
    for (const k of ['--color-control-border', '--color-chip-outline', '--color-focus']) {
      for (const bg of ['--color-surface', '--color-bg']) expect(contrastRatio(c(k), c(bg)), `${k} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('every score fill keeps its shape against the surface through the chip outline', () => {
    for (const st of SCORE_STEPS) {
      expect(contrastRatio(st.ink, st.fill)).toBeGreaterThanOrEqual(4.5);
      // The outline must stand apart from the surface; the fill is bounded by it.
      expect(contrastRatio(c('--color-chip-outline'), c('--color-surface'))).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('component CSS', () => {
  it('control boundaries use the control token, not the old cell edge', () => {
    for (const sel of ['.select', '.segmented', '.chip', '.tag', '.day-btn', '.btn-quiet', '.av-box']) {
      const rule = new RegExp(`${sel.replace('.', '\\.')}\\s*\\{[^}]*\\}`).exec(components)?.[0] ?? '';
      expect(rule, sel).toContain('--color-control-border');
    }
    expect(components).toMatch(/\.av-aspects path\.is-flagged \{ fill: var\(--color-control-border\)/);
  });
  it('the danger grid cannot push the page wider than 320 px', () => {
    expect(components).toMatch(/\.av-danger \{[^}]*grid-template-columns: minmax\(0, max-content\) minmax\(0, 1fr\)/);
    expect(components).toMatch(/@media \(max-width: 30rem\) \{[^}]*\.av-danger \{ grid-template-columns: minmax\(0, 1fr\)/);
  });
});
