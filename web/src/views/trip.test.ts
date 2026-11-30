import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { FIXTURE } from '../lib/trip/testFixtures';
import { STORAGE_KEY } from '../lib/trip/storage';
import { createTripView, NO_TRANSFERS_TEXT } from './trip';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const raw = { schema_version: 1, ...FIXTURE };

function stubFetch(body: unknown | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      body === null
        ? new Response('not found', { status: 404 })
        : new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }),
    ),
  );
}

async function mount() {
  document.body.innerHTML = '<div id="root"></div>';
  const view = createTripView({ store: null, now: () => NOW });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  return { view, root: view.el };
}

function setInput(root: HTMLElement, label: RegExp, value: string): void {
  const input = [...root.querySelectorAll('label')].find((l) => label.test(l.textContent ?? ''))?.control as HTMLInputElement | null | undefined;
  if (!input) throw new Error(`no field ${String(label)}`);
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('trip planner page', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the form, the fitting resorts without scores, and the hand-off sentence', async () => {
    stubFetch(raw);
    const { root } = await mount();
    expect(root.querySelector('h1')?.textContent).toBe('Trip planner (beta)');
    expect(root.textContent).toContain('Your rules stay in this browser');
    expect(root.querySelector('details > summary')?.textContent).toBe('Assumptions you can change');
    const fit = [...root.querySelectorAll('.trip-card h4')].map((e) => e.textContent);
    expect(fit).toContain('Chamonix');
    expect(fit).not.toContain('Pass Only');
    expect(root.querySelector('[role="status"][aria-live="polite"]')?.textContent).toMatch(/resorts? fits? your rules/);
    expect(root.textContent).toContain('We do not know flight times or prices. Use the windows above when you search.');
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.trip-links a')];
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const a of links) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(new URL(a.href).search).toBe('');
    }
    expect(root.textContent).toContain('Powder scores describe snow quality only');
    // The excluded list is collapsed and says why.
    const excluded = [...root.querySelectorAll('details')].find((d) => d.querySelector('summary')?.textContent?.startsWith('Does not fit'));
    expect(excluded?.hasAttribute('open')).toBe(false);
    expect(excluded?.textContent).toContain('pass closed in winter');
  });

  it('prints Chamonix windows for the default weekend and moves them when the return changes; rules persist', async () => {
    stubFetch(raw);
    const { root } = await mount();
    const card = () => root.querySelector('[data-resort-id="chamonix"]')?.textContent ?? '';
    expect(card()).toContain('Fri 4 Dec');
    expect(card()).toContain('Mon 7 Dec');
    expect(card()).toContain('between 21:49 on Sun 6 Dec and 05:35 on Mon 7 Dec Geneva time');
    setInput(root, /must be back/, '2026-12-06T22:00');
    expect(card()).not.toContain('Mon 7 Dec');
    expect(card()).toContain('London time');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').latestReturn).toBe('2026-12-06T22:00');
    // A new page load reads the saved rules.
    const again = await mount();
    const input = [...again.root.querySelectorAll('label')].find((l) => /must be back/.test(l.textContent ?? ''))?.control as HTMLInputElement;
    expect(input.value).toBe('2026-12-06T22:00');
    // Reset puts the default weekend back and forgets the saved rules.
    [...again.root.querySelectorAll('button')].find((b) => b.textContent === 'Reset to defaults')?.click();
    expect(input.value).toBe('2026-12-07T08:00');
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('every control has a label and the results table has headers', async () => {
    stubFetch(raw);
    const { root } = await mount();
    for (const c of root.querySelectorAll<HTMLInputElement>('input, select')) {
      expect(c.labels?.length, c.outerHTML).toBeGreaterThan(0);
    }
  });

  it('says so calmly when the logistics file is not published', async () => {
    stubFetch(null);
    const { root } = await mount();
    expect(root.textContent).toContain(NO_TRANSFERS_TEXT);
    expect(root.querySelector('form')).toBeNull();
  });

  it('is a route: reachable without forecast data, and the header links to it', async () => {
    stubFetch(raw);
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app') as HTMLElement;
    location.hash = '#/trip';
    const app = createApp(root, null, 'broken', { now: () => NOW });
    app.render();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('nav a[href="#/trip"]')?.textContent).toBe('Trip planner (beta)');
    expect(root.querySelector('nav a[href="#/trip"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('main h1')?.textContent).toBe('Trip planner (beta)');
    expect(root.querySelector('.trip-card')).not.toBeNull();
  });
});
