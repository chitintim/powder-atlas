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

type State = { border: boolean; shadow: boolean };

/** Which elements end up with a border or a shadow. Each selector is asked for once, not once per element, which keeps a full page quick. */
function states(root: HTMLElement): Map<Element, State> {
  const out = new Map<Element, State>();
  for (const r of ALL) {
    const border = hasBorder(r.body) ? true : clearsBorder(r.body) ? false : null;
    const sh = shadowOf(r.body);
    if (border === null && sh === null) continue;
    let found: Element[];
    try {
      found = [...root.querySelectorAll(r.selector)];
      if (root.matches(r.selector)) found.push(root);
    } catch {
      continue; // pseudo-classes the DOM does not model
    }
    for (const el of found) {
      const s = out.get(el) ?? { border: false, shadow: false };
      if (border !== null) s.border = border;
      if (sh !== null) s.shadow = sh !== 'none';
      out.set(el, s);
    }
  }
  return out;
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

describe.each(ROUTES)('sleek contracts on %s', (route) => {
  it('has no card inside a card', async () => {
    const root = await mount(route);
    const all = states(root);
    /** A card is a surface that stands off the page: a soft shadow, or the avalanche card's own hairline box. */
    const isCard = (el: Element): boolean => all.get(el)?.shadow === true || el.matches('.av-box');
    const nested = [...root.querySelectorAll('*')].filter((el) => isCard(el) && [...ancestors(el)].some(isCard)).map(describe_);
    expect(nested).toEqual([]);
  });
  it('has no element with both a border and a shadow', async () => {
    const root = await mount(route);
    const all = states(root);
    const both = [...root.querySelectorAll('*')].filter((el) => all.get(el)?.border === true && all.get(el)?.shadow === true).map(describe_);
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
