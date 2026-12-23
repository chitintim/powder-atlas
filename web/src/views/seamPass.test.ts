import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { validateProbabilityFile } from '../data/validate';
import { currentShares, powderDayNote, POWDER_DAY_FALLBACK } from '../lib/ensemble';
import { reloadPrefs } from '../lib/prefs';
import { FIXTURE } from '../lib/trip/testFixtures';
import { rawProbability, sampleStore } from '../testing/sampleFixtures';
import { createTripView } from './trip';

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});
afterEach(() => vi.unstubAllGlobals());

describe('Avalanche information links', () => {
  it('moving from another page to About at the avalanche section focuses and scrolls to it', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    document.body.innerHTML = '<div id="app"></div>';
    location.hash = '#/more';
    const app = createApp(document.getElementById('app') as HTMLElement, sampleStore(), null);
    app.render();
    await flush();
    location.hash = '#/about?s=avalanche';
    app.render();
    await flush();
    expect((document.activeElement as HTMLElement).id).toBe('about-ava');
    expect(scrolled).toContain('about-ava');
    app.destroy();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });
});

describe('a very short window', () => {
  const css = (name: string): string => readFileSync(`${process.cwd()}/src/styles/${name}.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** The body of the `max-height: 30rem` block. */
  const short = (name: string): string => /@media \(max-height: 30rem\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/.exec(css(name))?.[1] ?? '';

  it.each([
    ['base', '.site-header'],
    ['resort', '.subbar'],
    ['tabbar', '.tabbar'],
    ['trip', '.trip-summary'],
  ])('%s.css: %s stops sticking to the screen, after the rule that made it stick', (name, selector) => {
    expect(short(name)).toMatch(new RegExp(`\\${selector}\\s*\\{[^}]*position:\\s*static`));
    const all = css(name);
    expect(all.indexOf('@media (max-height: 30rem)')).toBeGreaterThan(all.search(new RegExp(`\\${selector}\\s*\\{[^}]*position:\\s*(sticky|fixed)`)));
  });
});

describe('trip results and old data', () => {
  it('warns above the ranking when the forecast is out of date', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ schema_version: 1, ...FIXTURE }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const view = createTripView({ store: sampleStore(), now: () => Date.parse('2026-12-10T12:00:00Z') });
    document.body.replaceChildren(view.el);
    await view.ready;
    expect(view.el.querySelector('.trip-results .stale-banner')?.textContent).toContain('Out of date');
    expect(view.el.querySelector('.trip-results .age-line')).not.toBeNull();
  });
});

describe('the powder-day note from the data', () => {
  const file = validateProbabilityFile(rawProbability('kiroro'));
  const withNotes = (...notes: string[]) => powderDayNote({ ...file, notes });

  it('keeps the definition and drops the closing sentence about the score', () => {
    expect(withNotes('x', 'A powder day here means 15 cm or more. It is a simple rule, not the powder score.')).toBe('A powder day here means 15 cm or more.');
  });
  it('shows the whole note when its wording has changed, and the fallback only when there is none', () => {
    const reworded = 'By powder day this page means 15 cm or more; a simple rule.';
    expect(withNotes('x', reworded)).toBe(reworded);
    expect(withNotes('x')).toBe(POWDER_DAY_FALLBACK);
  });
});

describe('forecast-run shares on the list pages', () => {
  it('are dropped once they are older than the resort page will summarise', () => {
    const at = '2026-12-22T00:00:00Z';
    const index = { schema_version: 1 as const, generated_at: at, fetched_at: at, model: 'm', band: 'mid' as const, note: '', resorts: {} };
    const hours = (n: number): number => Date.parse(at) + n * 3_600_000;
    expect(currentShares(index, hours(17))).toBe(index);
    expect(currentShares(index, hours(19))).toBeNull();
    expect(currentShares(null, hours(1))).toBeNull();
  });
});
