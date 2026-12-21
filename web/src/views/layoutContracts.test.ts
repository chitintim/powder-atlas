/// <reference types="node" />
import { describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createApp } from '../app';
import { sampleStore } from '../testing/sampleFixtures';

// The sleek rules, checked on every route from the class contracts in the source CSS (no layout engine here):
// one level of container (no card inside a card) and never a border and a shadow on one element.
vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});
class Immediate {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() {
    this.cb([{ isIntersecting: true }]);
  }
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', Immediate);
vi.stubGlobal('requestIdleCallback', (cb: () => void) => cb());
vi.stubGlobal('fetch', async (u: string) => {
  const m = /((?:data|logistics|terrain)\/[^?#]+)$/.exec(String(u));
  const f = m ? `public/${m[1]}` : '';
  if (!f || !existsSync(f)) return new Response('', { status: 404 });
  return new Response(readFileSync(f, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
});

const sheet = (name: string): string => readFileSync(`${process.cwd()}/src/styles/${name}.css`, 'utf8');

/** Every stylesheet in src/styles, in cascade order: the shared three first, then the rest by name, so a new file is policed automatically. */
function sheetNames(): string[] {
  const first = ['tokens', 'base', 'components'];
  const rest = readdirSync(`${process.cwd()}/src/styles`).filter((f) => f.endsWith('.css')).map((f) => f.slice(0, -4)).filter((n) => !first.includes(n)).sort();
  return [...first, ...rest];
}

interface Rule {
  selector: string;
  body: string;
}
/** Removes every at-rule block (@media, @keyframes) by brace matching. */
function withoutAtRules(css: string): string {
  let out = '';
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '@') {
      const open = css.indexOf('{', i);
      const semi = css.indexOf(';', i);
      if (semi !== -1 && (open === -1 || semi < open)) {
        i = semi;
        continue;
      }
      let depth = 0;
      let j = open;
      for (; j < css.length; j++) {
        if (css[j] === '{') depth++;
        if (css[j] === '}' && --depth === 0) break;
      }
      i = j;
      continue;
    }
    out += css[i];
  }
  return out;
}

/** Top-level rules in cascade order; rules inside @media are left out (they only restyle for size). */
function rules(): Rule[] {
  const out: Rule[] = [];
  for (const key of sheetNames()) {
    const css = withoutAtRules(sheet(key).replace(/\/\*[\s\S]*?\*\//g, ''));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const sel of (m[1] as string).split(',')) out.push({ selector: sel.trim(), body: m[2] as string });
  }
  return out;
}

const ALL = rules();
const hasBorder = (body: string): boolean => /(^|;|\s)border(-top|-right|-bottom|-left)?\s*:\s*(?!0\b|none)[^;]*(\d+px|\dpx|var\(--[a-z-]+\))/.test(body) && !/border(-top|-right|-bottom|-left)?\s*:\s*(0|none)\b/.test(body);
const clearsBorder = (body: string): boolean => /(^|;|\s)border(-top|-right|-bottom|-left)?\s*:\s*(0|none)\b/.test(body);
const shadowOf = (body: string): string | null => /box-shadow\s*:\s*([^;]+)/.exec(body)?.[1]?.trim() ?? null;

function matches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false; // pseudo-classes the DOM does not model
  }
}

function state(el: Element): { border: boolean; shadow: boolean } {
  let border = false;
  let shadow = false;
  for (const r of ALL) {
    if (!matches(el, r.selector)) continue;
    if (hasBorder(r.body)) border = true;
    else if (clearsBorder(r.body)) border = false;
    const sh = shadowOf(r.body);
    if (sh !== null) shadow = sh !== 'none';
  }
  return { border, shadow };
}

const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 5));
};
async function mount(hash: string): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  createApp(root, sampleStore(), null, { now: () => Date.parse('2026-11-30T17:00:00Z') }).render();
  await flush();
  return root;
}

const ROUTES = ['#/', '#/outlook', '#/resort/kiroro', '#/trip', '#/model', '#/about'];
/** A card is a surface that stands off the page: a soft shadow, or the avalanche card's own hairline box. */
const isCard = (el: Element): boolean => state(el).shadow || el.matches('.av-box');

describe.each(ROUTES)('sleek contracts on %s', (route) => {
  it('has no card inside a card', async () => {
    const root = await mount(route);
    const nested = [...root.querySelectorAll('*')].filter((el) => isCard(el) && el.parentElement?.closest('*') && [...ancestors(el)].some(isCard)).map(describe_);
    expect(nested).toEqual([]);
  });
  it('has no element with both a border and a shadow', async () => {
    const root = await mount(route);
    const both = [...root.querySelectorAll('*')].filter((el) => {
      const s = state(el);
      return s.border && s.shadow;
    }).map(describe_);
    expect(both).toEqual([]);
  });
});

function* ancestors(el: Element): Generator<Element> {
  for (let p = el.parentElement; p; p = p.parentElement) yield p;
}
function describe_(el: Element): string {
  return `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').split(' ').join('.')}`;
}

describe('the css reader itself', () => {
  it('sees the card and border rules it is meant to police', () => {
    expect(ALL.length, JSON.stringify(ALL.slice(0, 3))).toBeGreaterThan(300);
    expect(ALL.some((r) => r.selector === '.rank-link' && shadowOf(r.body) !== null)).toBe(true);
    expect(ALL.some((r) => r.selector === '.avalanche .av-box' && hasBorder(r.body))).toBe(true);
    expect(ALL.length).toBeGreaterThan(300);
    expect(sheetNames()).toEqual(expect.arrayContaining(['tokens', 'home', 'resort', 'avalanche', 'outlook', 'trip']));
  });
});
