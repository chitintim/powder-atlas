/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');
const css = read('./powder-map.css');

/** The text between the braces of the first at-rule whose prelude contains `needle`. */
function atRule(needle: string): string {
  const at = css.indexOf(needle);
  if (at < 0) return '';
  const open = css.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  return '';
}

describe('the powder map on short stages', () => {
  const stacked = atRule('(max-height:');
  it('stacks toolbar, map and legend in normal flow under a height query, as it does on narrow screens', () => {
    expect(stacked).not.toBe('');
    expect(stacked).toMatch(/\.map-stage \.terrain-map\s*\{[^}]*grid-area:\s*2 \/ 1/);
    expect(stacked).toMatch(/\.map-toolbar\s*\{[^}]*grid-area:\s*1 \/ 1[^}]*max-height:\s*none/);
    expect(stacked).toMatch(/\.map-bottom\s*\{[^}]*grid-area:\s*3 \/ 1[^}]*max-height:\s*none/);
  });
  it('the height query reaches stages up to about 520 px of map (70vh)', () => {
    const m = /\(max-height:\s*([\d.]+)rem\)/.exec(css);
    expect(m).not.toBeNull();
    // 70vh map is under 520 px when the viewport is under about 743 px (46.4 rem).
    expect(Number(m?.[1]) * 16 * 0.7).toBeGreaterThanOrEqual(520);
  });
  it('the overlay layout (toolbar and legend over the map) only exists outside those queries', () => {
    const outside = css.replace(stacked, '');
    expect(outside).toMatch(/\.map-toolbar \{ grid-area: 1 \/ 1; align-self: start/);
  });
});
