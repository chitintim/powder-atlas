/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');
const css = read('./powder-map.css');

describe('the powder map layout', () => {
  it('is one column on every screen: the controls and legend follow the map and never cover it', () => {
    expect(css).toMatch(/\.map-stage \{ display: flex; flex-direction: column;/);
    for (const sel of ['.map-toolbar', '.map-bottom', '.map-readout']) {
      const rule = new RegExp(`\\${sel} \\{([^}]*)\\}`).exec(css)?.[1] ?? 'missing';
      expect(rule, sel).not.toBe('missing');
      expect(rule, sel).not.toMatch(/position:|grid-area/);
    }
  });

  it('in full screen scrolls everything under the pinned safety line, with a map of at least 180 px', () => {
    expect(css).toMatch(/\.map-safety \{ flex: none;/);
    expect(css).toMatch(/\.is-fullscreen \.map-scroll \{[^}]*min-height: 0; overflow: auto;/);
    expect(css).toMatch(/\.map-scroll > \.map-frame \{[^}]*min-height: 180px;/);
  });
});
