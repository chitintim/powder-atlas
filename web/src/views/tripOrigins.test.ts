import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexResort, OutlookDay } from '../data/types';
import { FIXTURE } from '../lib/trip/testFixtures';
import { reloadPrefs, setPrefs, toggleFavourite } from '../lib/prefs';
import type { Store } from '../state';
import { parseHash } from '../lib/router';
import { createTripView, NO_ORIGINS_TEXT } from './trip';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const file = (p: string): string => readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8');

function stubFiles(opts: { origins?: boolean } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('origins.json')) return opts.origins === false ? new Response('nope', { status: 404 }) : new Response(file('origins.json'), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response(file(u.includes('routes.json') ? 'routes.json' : 'transfers.json'), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
}

function day(date: string, best_score: number, snow = 12): OutlookDay {
  return { date, kind: 'forecast', best_score, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: snow, headline: 'Fresh snow on top.', confidence: 'medium' };
}
function resort(id: string, region: string, outlook: OutlookDay[]): IndexResort {
  return { id, name: id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), name_local: null, country: 'FR', region, timezone: 'Europe/Paris', lat: 45, lon: 6, elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook };
}
const week = (score: number): OutlookDay[] => ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'].map((d, i) => day(d, score - i * 3, 10 + i));
function store(): Store {
  const resorts = [resort('chamonix', 'french-alps', week(70)), resort('val-thorens', 'french-alps', week(60)), resort('hakuba', 'niigata-nagano', week(55))];
  return { index: { resorts }, getProbabilityIndex: async () => null } as unknown as Store;
}

const linkState = () => {
  const route = parseHash(location.hash);
  return route.name === 'trip' && route.query ? { initial: route.query } : {};
};

async function mount(opts: { store?: Store | null; replaceHash?: (h: string) => void } = {}) {
  document.body.innerHTML = '<div id="root"></div>';
  const view = createTripView({ store: opts.store === undefined ? store() : opts.store, now: () => NOW, timeZone: () => 'Europe/London', ...linkState(), ...(opts.replaceHash ? { replaceHash: opts.replaceHash } : {}) });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  mounted.push(view);
  return view;
}
/** Every mounted view listens for unit and favourite changes, so leftovers would repaint on each later test. */
const mounted: ReturnType<typeof createTripView>[] = [];
afterEach(() => {
  for (const v of mounted.splice(0)) v.destroy?.();
});
const control = (root: HTMLElement, label: RegExp): HTMLInputElement | HTMLSelectElement => {
  const l = [...root.querySelectorAll('label')].find((x) => label.test(x.textContent ?? ''));
  if (!l?.control) throw new Error(`no field ${String(label)}`);
  return l.control as HTMLInputElement | HTMLSelectElement;
};
const chip = (root: HTMLElement, text: string): HTMLButtonElement => {
  const b = [...root.querySelectorAll<HTMLButtonElement>('button.trip-chip')].find((x) => x.textContent === text);
  if (!b) throw new Error(`no chip ${text}`);
  return b;
};
const pressed = (root: HTMLElement): string[] => [...root.querySelectorAll('button.trip-chip[aria-pressed="true"]')].map((b) => b.textContent ?? '');
const city = (el: HTMLElement): HTMLInputElement => el.querySelector('input.trip-city') as HTMLInputElement;
/** Opens the city list and presses one city, as a visitor would. */
const choose = (el: HTMLElement, id: string): void => {
  const input = city(el);
  input.focus();
  input.click();
  (el.querySelector(`[data-origin-id="${id}"]`) as HTMLElement).click();
};

describe('trips: where from, when, how far', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip');
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('credits each data source once, though both travel files name the airport data', async () => {
    stubFiles();
    await mount();
    const line = [...document.querySelectorAll('.trip p.small')].map((p) => p.textContent ?? '').find((t) => t.startsWith('Data: ')) ?? '';
    expect(line.match(/OurAirports/g)).toHaveLength(1);
    expect(line).toContain('OpenStreetMap');
  });

  it('offers every departure city, grouped, with "already there" last; London is the default', async () => {
    const { el } = await mount();
    expect(city(el).value).toBe('London');
    city(el).click();
    expect([...el.querySelectorAll('[role="listbox"] [role="group"]')].map((g) => g.getAttribute('aria-label'))).toEqual(['UK & Ireland', 'Europe', 'Middle East', 'Asia', 'Australia & New Zealand', 'North America', 'South America & Africa', 'I’m already there']);
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(84);
    expect(el.textContent).toContain('London time');
  });

  it('presets are toggle buttons that fill the two dates; Pick dates shows the fields', async () => {
    const { el } = await mount();
    expect(pressed(el)).toContain('This weekend');
    expect(el.querySelector('.trip-window-line')?.textContent).toBe('Fri 25 Dec 18:00 to Mon 28 Dec 08:00 (London time)');
    expect((el.querySelector('#trip-dates') as HTMLElement).hidden).toBe(true);
    chip(el, 'Long weekend').click();
    expect(pressed(el)).toContain('Long weekend');
    expect((control(el, /can leave/) as HTMLInputElement).value).toBe('2026-12-24T17:00');
    expect((control(el, /must be back/) as HTMLInputElement).value).toBe('2026-12-28T12:00');
    chip(el, '9 nights').click();
    expect((control(el, /must be back/) as HTMLInputElement).value).toBe('2027-01-03T20:00');
    chip(el, 'Pick dates').click();
    expect((el.querySelector('#trip-dates') as HTMLElement).hidden).toBe(false);
    const input = control(el, /must be back/) as HTMLInputElement;
    input.value = '2026-12-30T10:00';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(pressed(el)).toEqual(expect.arrayContaining(['Pick dates']));
    expect(pressed(el)).not.toContain('9 nights');
  });

  it('how far: door to slopes, drive and ski days are chips; the choice is remembered', async () => {
    const { el } = await mount();
    expect(pressed(el)).toEqual(expect.arrayContaining(['Any', '4 h', '2']));
    chip(el, '8 h').click();
    chip(el, '2 h').click();
    chip(el, '3').click();
    expect(pressed(el)).toEqual(expect.arrayContaining(['8 h', '2 h', '3']));
    const saved = JSON.parse(localStorage.getItem('powder-atlas.trip-rules.v2') ?? '{}');
    expect(saved).toMatchObject({ v: 2, maxDoorToSlopesMin: 480, maxDriveMin: 120, minSkiDays: 3, originId: 'london' });
    const again = await mount();
    expect(pressed(again.el)).toEqual(expect.arrayContaining(['8 h', '2 h', '3']));
  });

  it('every control has a name and every chip is a real button', async () => {
    const { el } = await mount();
    for (const c of el.querySelectorAll<HTMLInputElement>('input, select')) expect(c.labels?.length, c.outerHTML).toBeGreaterThan(0);
    for (const g of el.querySelectorAll('.trip-chiprow[role="group"]')) expect(g.getAttribute('aria-labelledby') ?? g.getAttribute('aria-label')).toBeTruthy();
    expect(el.querySelectorAll('button.trip-chip').length).toBeGreaterThanOrEqual(13);
  });
});

describe('trips: other departure cities', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip');
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Hong Kong: its own time zone, flights marked as estimates, a change of plane shown as an assumption', async () => {
    const { el } = await mount();
    choose(el, 'hong-kong');
    expect(el.textContent).toContain('Hong Kong time');
    expect(el.querySelector('.trip-window-line')?.textContent).toContain('(Hong Kong time)');
    chip(el, '9 nights').click();
    const lines = [...el.querySelectorAll('.trip-card .trip-travel')].map((n) => n.textContent ?? '');
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatch(/\(estimate\)/);
    expect(lines.some((l) => l.includes('one change of plane assumed'))).toBe(true);
    // The assumption is a visible setting the user can switch off.
    const box = control(el, /Assume one change of plane/) as HTMLInputElement;
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect([...el.querySelectorAll('.trip-card .trip-travel')].some((n) => (n.textContent ?? '').includes('one change of plane assumed'))).toBe(false);
  });

  it('numbers typed for one city never show up for another', async () => {
    const { el } = await mount();
    const lon = control(el, /^London to Geneva/) as HTMLInputElement;
    lon.value = '95';
    lon.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.querySelector('li[data-resort-id="chamonix"] .trip-assumed')?.textContent).toContain('95 min flight');
    choose(el, 'paris');
    expect((control(el, /^Paris to Geneva/) as HTMLInputElement).value).toBe('');
    expect(el.querySelector('li[data-resort-id="chamonix"] .trip-assumed')?.textContent).not.toContain('95 min');
    choose(el, 'london');
    expect((control(el, /^London to Geneva/) as HTMLInputElement).value).toBe('95');
  });

  it('"already there": Geneva has no flight, says what is outside its cover, and drops the airport buffers', async () => {
    const { el } = await mount();
    choose(el, 'geneva');
    expect(el.textContent).toContain('You’re already there, so we count no flight.');
    const travel = el.querySelector('li[data-resort-id="chamonix"] .trip-travel')?.textContent ?? '';
    expect(travel).toMatch(/^Start at Geneva: \d h( \d+ min)? drive/);
    expect(el.querySelector('li[data-resort-id="chamonix"]')?.textContent).not.toMatch(/flight window/i);
    expect(el.querySelector('.trip-outside')?.textContent).toMatch(/outside what we cover from Geneva/);
    expect(el.querySelector('.trip-summary')?.textContent).toMatch(/resorts fit\. Highest score: /);
    expect(el.textContent).not.toContain('Home or work to the departure airport');
    expect(el.textContent).not.toMatch(/Geneva to .* \(minutes\)/);
  });

  it('without the origins file: London from the built-in table, and a plain note about other cities', async () => {
    stubFiles({ origins: false });
    const { el } = await mount();
    expect(city(el).value).toBe('London');
    city(el).click();
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(1);
    expect(el.textContent).toContain(NO_ORIGINS_TEXT);
    expect(el.querySelector('li[data-resort-id="chamonix"]')).not.toBeNull();
    expect(el.querySelector('li[data-resort-id="chamonix"] .trip-assumed')?.textContent).toContain('100 min flight to Geneva (assumption, not a schedule)');
    expect(el.textContent).not.toContain('Assume one change of plane');
  });
});

describe('trips: the plan in the address bar', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads origin, dates and limits from the link, and writes every change back through replaceHash', async () => {
    history.replaceState(null, '', '#/trip?from=seoul&leave=2026-12-25T18:00&back=2026-12-28T08:00&drive=180&door=720&days=1&conn=0');
    const seen: string[] = [];
    const { el } = await mount({ replaceHash: (h) => seen.push(h) });
    expect(city(el).value).toBe('Seoul');
    expect(pressed(el)).toEqual(expect.arrayContaining(['This weekend', '12 h', '3 h', '1']));
    expect(seen[seen.length - 1]).toBe('#/trip?from=seoul&leave=2026-12-25T18:00&back=2026-12-28T08:00&drive=180&door=720&days=1&conn=0');
    chip(el, 'Long weekend').click();
    expect(seen[seen.length - 1]).toContain('leave=2026-12-24T17:00');
    expect(seen[seen.length - 1]).toContain('back=2026-12-28T12:00');
  });

  it('without a replaceHash it still keeps the address bar in step', async () => {
    history.replaceState(null, '', '#/trip');
    await mount();
    expect(location.hash).toMatch(/^#\/trip\?leave=2026-12-25T18:00&back=2026-12-28T08:00/);
    // A guessed city stays out of the address: reloading must not turn the guess into a choice.
    expect(location.hash).not.toContain('from=');
  });

  it('a link with dates that have passed says so and uses the coming weekend', async () => {
    history.replaceState(null, '', '#/trip?from=paris&leave=2026-11-01T18:00&back=2026-11-04T08:00');
    const { el } = await mount();
    expect(el.textContent).toContain('The dates in that link have passed');
    expect((control(el, /can leave/) as HTMLInputElement).value).toBe('2026-12-25T18:00');
    expect(city(el).value).toBe('Paris');
  });
});

describe('trips: results', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip');
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts with the best reachable powder, then compact cards with day chips, new snow, one travel line and a date link', async () => {
    const { el } = await mount();
    expect(el.querySelector('#trip-pick-heading')?.textContent).toBe('Best average');
    expect(el.querySelector('.trip-pick .trip-card.is-pick')).not.toBeNull();
    const card = el.querySelector('li[data-resort-id="chamonix"]') as HTMLElement;
        expect(card.querySelectorAll('.trip-day').length).toBeGreaterThanOrEqual(2);
    expect(card.querySelector('.trip-snow')?.textContent).toMatch(/^Sat: \d+\s*cm new by 09:00, forecast$/);
    expect(card.querySelector('.trip-travel')?.textContent).toMatch(/^About \d h( \d+ min)? flying to Geneva \(estimate\), then \d h( \d+ min)? drive/);
    // Every result needs a night flight from London this weekend: said once above, not on each card.
    expect(el.querySelector('.trip-night')?.textContent).toMatch(/^All of these need a night flight( home)?\.$/);
    expect(el.querySelector('.trip-fit')).toBeNull();
    expect(card.querySelector('h3.trip-name')).not.toBeNull();
    expect(card.querySelector('.trip-name a')?.getAttribute('href')).toBe('#/resort/chamonix?date=2026-12-26');
    expect(card.querySelector('.fav-btn')).not.toBeNull();
    // Details are folded until asked for.
    const toggle = card.querySelector('.trip-toggle') as HTMLButtonElement;
    const more = card.querySelector('.trip-more-body') as HTMLElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(more.hidden).toBe(true);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(more.hidden).toBe(false);
    expect(more.textContent).toContain('Outbound flight window');
  });

  it('new snow follows the units setting', async () => {
    const { el } = await mount();
    expect(el.querySelector('li[data-resort-id="chamonix"] .trip-snow')?.textContent).toMatch(/\d+\s*cm/);
    setPrefs({ units: { snow: 'in' } });
    expect(el.querySelector('li[data-resort-id="chamonix"] .trip-snow')?.textContent).toMatch(/\d+\s*in/);
  });

  it('filters by region and by my resorts without rebuilding the cards', async () => {
    const { el } = await mount();
    const cards = () => [...el.querySelectorAll<HTMLElement>('.trip-list > li[data-resort-id]')];
    const all = cards().filter((c) => !c.hidden).length;
    const opened = el.querySelector('li[data-resort-id="chamonix"] .trip-toggle') as HTMLButtonElement;
    opened.click();
    (el.querySelector('[data-filter="french-alps"]') as HTMLButtonElement).click();
    expect(cards().filter((c) => !c.hidden).every((c) => c.dataset['region'] === 'french-alps')).toBe(true);
    expect(el.querySelector('[data-filter="french-alps"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(opened.getAttribute('aria-expanded')).toBe('true');
    (el.querySelector('[data-filter="all"]') as HTMLButtonElement).click();
    expect(cards().filter((c) => !c.hidden)).toHaveLength(all);
    toggleFavourite('val-thorens');
    expect(el.querySelector('[data-filter="my"]')).toBeNull(); // appears on the next recalculation
    chip(el, '3 h').click();
    (el.querySelector('[data-filter="my"]') as HTMLButtonElement).click();
    expect(cards().filter((c) => !c.hidden).map((c) => c.dataset['resortId'])).toEqual(['val-thorens']);
  });

  it('when no single step helps, the empty list offers to remove every limit, and that works', async () => {
    const { el } = await mount();
    chip(el, '4').click();
    chip(el, '2 h').click();
    chip(el, '8 h').click();
    expect(el.querySelector('.trip-list li')).toBeNull();
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.trip-relax')];
    expect(buttons.map((b) => b.dataset['relax'])).toEqual(['all']);
    expect(el.querySelector('.trip-empty')?.textContent).toBe('Nothing fits these times. Try one of these:');
    expect(el.textContent).not.toMatch(/\.json|logistics\//);
    (el.querySelector('[data-relax="all"]') as HTMLButtonElement).click();
    expect(el.querySelector('.trip-list li')).not.toBeNull();
    expect(pressed(el)).toContain('Any');
    expect(document.activeElement).toBe(el.querySelector('.trip-summary'));
  });

  it('with no forecast it says so in the pick and keeps the list', async () => {
    const { el } = await mount({ store: null });
    expect(el.querySelector('.trip-pick')?.textContent).toContain('We could not load the snow forecast');
    expect(el.querySelector('li[data-resort-id="chamonix"]')).not.toBeNull();
  });

  it('dates beyond the forecast say it stops 6 days ahead', async () => {
    const { el } = await mount();
    chip(el, 'Next weekend').click();
    expect(el.querySelector('.trip-pick')?.textContent).toContain('Snow forecasts reach at most 6 days ahead');
  });

  it('keeps the accuracy note on screen, short, with the longer text one tap away, and never claims a direct flight or a price', async () => {
    const { el } = await mount();
    const note = el.querySelector('.trip-accuracy') as HTMLElement;
    expect(note.querySelector('p')?.textContent).toBe('Rough times for choosing, not booking. We don’t know timetables, prices, visas or what is open.');
    expect(note.querySelector('details summary')?.textContent).toBe('How good are these times?');
    expect(note.querySelector('details')?.textContent).toContain('one in ten over 70 minutes');
    // A nonstop is only ever "listed", never available, and there is never a price.
    const page = el.textContent ?? '';
    expect(page).not.toMatch(/direct flights? (exist|available|from)|flights? (is|are) available|there (is|are) (a )?(direct|nonstop)|[£€$]\s?\d/i);
  });
});

describe('trips: wording and structure', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip');
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the avalanche words out of the page, apart from the standing disclaimer and the site’s score caption', async () => {
    const { el } = await mount();
    const copy = el.cloneNode(true) as HTMLElement;
    for (const p of copy.querySelectorAll('p')) if (/avalanche forecasts or ratings|Not a safety rating/.test(p.textContent ?? '')) p.remove();
    expect(copy.textContent).not.toMatch(/\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i);
  });

  it('every details button points at a real panel, and the panel starts closed', async () => {
    const { el } = await mount();
    const toggles = [...el.querySelectorAll<HTMLButtonElement>('.trip-toggle')];
    expect(toggles.length).toBeGreaterThan(3);
    for (const t of toggles) {
      const panel = document.getElementById(t.getAttribute('aria-controls') ?? '');
      expect(panel, t.outerHTML).not.toBeNull();
      expect(panel?.hidden).toBe(true);
      expect(t.getAttribute('aria-expanded')).toBe('false');
    }
  });

  it('Reset keeps the city, puts the weekend back and forgets the saved rules', async () => {
    const { el } = await mount();
    choose(el, 'paris');
    chip(el, 'Long weekend').click();
    chip(el, '8 h').click();
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Reset to defaults')?.click();
    expect(city(el).value).toBe('Paris');
    expect((control(el, /must be back/) as HTMLInputElement).value).toBe('2026-12-28T08:00');
    expect(pressed(el)).toContain('Any');
    expect(localStorage.getItem('powder-atlas.trip-rules.v2')).toBeNull();
  });

  it('a version 1 save from before many cities is read as London’s', async () => {
    localStorage.setItem('powder-atlas.trip-rules.v1', JSON.stringify({ maxDriveMin: 120, minSkiDays: 3, assumedFlightMin: { GVA: 95 } }));
    const { el } = await mount();
    expect(city(el).value).toBe('London');
    expect(pressed(el)).toEqual(expect.arrayContaining(['2 h', '3']));
    expect((control(el, /^London to Geneva/) as HTMLInputElement).value).toBe('95');
    choose(el, 'paris');
    expect((control(el, /^Paris to Geneva/) as HTMLInputElement).value).toBe('');
  });
});

describe('trips: honesty about a flagged route', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip');
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (String(u).includes('origins.json') ? new Response('', { status: 404 }) : new Response(JSON.stringify({ schema_version: 1, ...FIXTURE }), { status: 200, headers: { 'content-type': 'application/json' } }))));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('the "Check" tag is followed by a space and then its text', async () => {
    const { el } = await mount({ store: null });
    const p = el.querySelector('li[data-resort-id="chamonix"] .trip-check') as HTMLElement;
    expect(p.textContent).toBe('Check The last bit of the drive is our own estimate.');
  });
});

describe('trips: already in Tokyo', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip?from=tokyo');
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Niseko is reached by a listed flight from Haneda, with its search link, airport steps and accuracy note', async () => {
    const { el } = await mount();
    const card = el.querySelector('li[data-resort-id="niseko-united"]') as HTMLElement;
    expect(card.querySelector('.trip-travel')?.textContent).toMatch(/^About .* flying from Tokyo Haneda to New Chitose \(estimate\), then /);
    const hrefs = [...card.querySelectorAll('.trip-links a')].map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.join(' ')).toMatch(/from%20HND%20to%20CTS/);
    expect(hrefs.join(' ')).toContain('/hnd/cts/');
    expect(el.textContent).toContain('add a listed flight inside Japan for resorts further off');
    expect(el.textContent).toContain('At the airport before take-off');
    expect(control(el, /^Tokyo Haneda \(HND\) to .*\(CTS\) \(minutes\)|^Tokyo.*to New Chitose.*\(minutes\)/)).toBeTruthy();
    expect(el.textContent).toContain('If you are already in Tokyo or Sapporo we add a listed flight inside Japan');
    expect(el.querySelector('.trip-route-note')).not.toBeNull();
  });
});

describe('trips: a long trip keeps its cards short', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
    history.replaceState(null, '', '#/trip');
    stubFiles();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('one line of scores with the lowest and how many days are forecast; every day stays under Details', async () => {
    const { el } = await mount();
    const card = (): HTMLElement => el.querySelector('[data-resort-id="chamonix"]:not([data-dupe]), [data-pick-id="chamonix"]') as HTMLElement;
    expect(card().querySelector('.trip-chips-days')).not.toBeNull();
    chip(el, '9 nights').click();
    expect(card().querySelector('.trip-chips-days')).toBeNull();
    expect(card().querySelector('.trip-snow')).toBeNull();
    const line = card().querySelector('.trip-scoreline')?.textContent ?? '';
    expect(line).toMatch(/^Scores: average \d+, lowest \d+ \(\d+ of \d+ ski days forecast\)\.$/);
    const days = card().querySelectorAll('.trip-daylist li').length;
    expect(line).toContain(` of ${days} ski days`);
    expect(el.querySelector('.trip-winter')?.closest('details')).toBeNull();
  });
});
