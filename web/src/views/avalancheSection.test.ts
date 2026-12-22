import { dayParts } from '../lib/format';
import { describe, expect, it } from 'vitest';
import { loadAvalanche, type FetchLike } from '../data/load';
import type { AvalancheFile, Day } from '../data/types';
import { validateAvalancheFile } from '../data/validate';
import { rawAvalanche, sampleAvalanche, sampleResort } from '../testing/sampleFixtures';
import { createAvalancheSection, LOAD_FAILED, RECENT_CAVEAT, RECENT_TITLE, STANDING_LINE } from './avalancheSection';
import { STANDING_DISCLAIMER } from '../config/disclaimer';

const NOW = Date.parse('2026-11-30T12:00:00Z'); // before the sample "current" bulletin runs out (2026-12-01 18:00 +01:00)
const day = (): Day => sampleResort('val-disere').days[3] as Day;

async function mount(file: Promise<AvalancheFile>, now = NOW) {
  const sec = createAvalancheSection({ avalanche: file, now: () => now });
  sec.setDay(day());
  await sec.ready;
  return sec.el;
}
const mountId = (id: string, now?: number) => mount(Promise.resolve(sampleAvalanche(id)), now);
const text = (el: Element) => el.textContent ?? '';

/** The section text with every closed or open <details> and the "Recent loading" block removed. */
function outsideDetails(el: HTMLElement): string {
  const c = el.cloneNode(true) as HTMLElement;
  c.querySelectorAll('details, .av-recent').forEach((n) => n.remove());
  return text(c);
}

describe('every status', () => {
  for (const id of ['val-disere', 'chamonix', 'hakuba', 'kiroro']) {
    it(`${id}: disclaimer and the standing line are present`, async () => {
      const el = await mountId(id);
      expect(text(el)).toContain(sampleAvalanche(id).disclaimer);
      expect(text(el)).toContain(STANDING_LINE);
      expect(el.querySelector('h2')?.textContent).toBe('Avalanche information');
    });
    it(`${id}: no score-scale classes or colour attributes anywhere in the section`, async () => {
      const el = await mountId(id);
      for (const n of el.querySelectorAll('*')) {
        expect(n.getAttribute('class') ?? '').not.toMatch(/score|step-|chip/);
        expect(n.hasAttribute('data-step')).toBe(false);
        expect(n.getAttribute('style')).toBeNull();
      }
    });
  }
});

describe('current', () => {
  it('shows provider, region, times in the bulletin zone, levels exactly as published, aspects, link, licence', async () => {
    const file = sampleAvalanche('val-disere');
    const el = await mountId('val-disere');
    const t = text(el);
    expect(t).toContain('Météo-France — Haute-Tarentaise');
    expect(t).toContain('Issued 30 Nov 16:00');
    expect(t).toContain('Valid until 1 Dec 18:00');
    expect(t).toContain('UTC+01:00');
    const dd = [...el.querySelectorAll('.av-danger dd')].map((n) => n.textContent);
    expect(dd).toContain('3 considerable');
    expect(dd).toContain('2 moderate');
    const rows = [...el.querySelectorAll('.av-danger dt')].map((n) => n.textContent);
    expect(rows).toContain('Above 2200 m');
    expect(rows).toContain('Below 2200 m');
    const levels = [...(file.bulletin?.danger.by_elevation.map((r) => r.level) ?? []), file.bulletin?.danger.max];
    expect([...el.querySelectorAll('.av-danger dd[data-level]')].map((n) => Number(n.getAttribute('data-level')))).toEqual(levels);
    expect(t).toContain('Slope directions flagged in the bulletin: N, NE, E.');
    const svg = el.querySelector('svg.av-aspects');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelectorAll('path')).toHaveLength(8);
    expect(svg?.querySelectorAll('path.is-flagged')).toHaveLength(3);
    expect(el.querySelector('a.av-link')?.getAttribute('href')).toBe(file.official_url);
    expect(t).toContain('Licence: Licence Ouverte 2.0.');
    expect(t).toContain(file.attribution as string);
  });
  it('French text is verbatim, in a lang="fr" block inside a closed <details>', async () => {
    const file = sampleAvalanche('val-disere');
    const el = await mountId('val-disere');
    const det = el.querySelector('details') as HTMLDetailsElement;
    expect(det.open).toBe(false);
    expect(det.querySelector('summary')?.textContent).toBe('Bulletin text (French, as published)');
    const fr = det.querySelector('[lang="fr"]') as HTMLElement;
    expect(fr).not.toBeNull();
    for (const t of file.bulletin?.texts_fr ?? []) {
      expect(text(fr)).toContain(t.title);
      expect([...fr.querySelectorAll('p')].map((p) => p.textContent)).toContain(t.body);
    }
    expect([...fr.querySelectorAll('p')].map((p) => p.textContent)).toContain(file.bulletin?.aspects_comment_fr);
  });
  it('a "current" file that has run out by the time it is viewed is shown as expired', async () => {
    const el = await mountId('val-disere', Date.parse('2026-12-02T00:00:00Z'));
    expect(el.querySelector('.av-danger')?.closest('details')).not.toBeNull();
    expect(outsideDetails(el)).not.toMatch(/considerable|moderate/);
    expect(text(el)).toContain('This is not today\'s bulletin');
    expect(text(el)).toContain('No current official bulletin is loaded here.');
  });
});

describe('expired', () => {
  it('message and official link come first; the bulletin is only inside a closed <details> with its dates', async () => {
    const file = sampleAvalanche('chamonix');
    const el = await mountId('chamonix');
    const first = el.querySelector('a[href], button, summary, input, select, textarea') as HTMLElement;
    expect(first.tagName).toBe('A');
    expect(first.getAttribute('href')).toBe(file.official_url);
    expect(first.textContent).toBe('Open today\u2019s official bulletin (Météo-France)');
    expect(text(el)).toContain(file.message);
    expect(el.querySelector('h3')?.textContent).toBe('No current official bulletin is loaded here.');
    const det = el.querySelector('details') as HTMLDetailsElement;
    expect(det.open).toBe(false);
    expect(el.querySelectorAll('details')).toHaveLength(1);
    expect(det.querySelector('summary')?.textContent).toBe('For reference only: last bulletin we could load (issued 28 Nov 16:00, expired 29 Nov 18:00, UTC+01:00)');
    expect(det.textContent).toContain('Expired. This is not today\u2019s bulletin. Do not use it to plan.');
    // link and message precede the details in document order
    expect(first.compareDocumentPosition(det) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('danger numerals and scale words are absent outside the <details>', async () => {
    const file = sampleAvalanche('chamonix');
    const el = await mountId('chamonix');
    const out = outsideDetails(el);
    // sample levels are 3 and 2 (evolution 4); no standalone 1-5 digit may appear outside
    expect(out).not.toMatch(/(?<![\w.:+-])[1-5](?![\w.:%-])/);
    expect(out).not.toMatch(/low|moderate|considerable|very high|level \d/i);
    expect(el.querySelectorAll('[data-level]')).toHaveLength(3);
    for (const n of el.querySelectorAll('[data-level]')) expect(n.closest('details')).not.toBeNull();
    expect(file.bulletin?.danger.by_elevation.map((r) => r.level)).toEqual([3, 2]);
  });
  it('inside the fold, numbers are plain (no scale words) and the evolution is given as published', async () => {
    const el = await mountId('chamonix');
    const det = el.querySelector('details') as HTMLElement;
    expect([...det.querySelectorAll('.av-danger dd')].map((n) => n.textContent)).toContain('level 3');
    expect(text(det)).toContain('above, 2400 m, ">2400": 4');
    expect(text(det)).not.toMatch(/considerable|moderate/);
    expect(det.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('other statuses', () => {
  it('link_only: message and the local centre link as the main action', async () => {
    const file = sampleAvalanche('hakuba');
    const el = await mountId('hakuba');
    expect(text(el)).toContain(file.message);
    const a = el.querySelector('a.av-link-main') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe(file.official_url);
    expect(a.textContent).toBe(file.official_label);
    expect(el.querySelector('details')).toBeNull();
  });
  it('no_official_bulletin: says it is not a sign of safety and invents no link', async () => {
    const el = await mountId('kiroro');
    expect(text(el)).toContain('That is not a sign of safety.');
    expect(el.querySelector('a')).toBeNull();
  });
  it('no_official_bulletin ignores a link even if the file carries one', async () => {
    const raw = rawAvalanche('kiroro') as Record<string, unknown>;
    raw.official_url = 'https://example.org/x';
    const el = await mount(Promise.resolve(validateAvalancheFile(raw)));
    expect(el.querySelector('a')).toBeNull();
  });
  it('none_in_season: message and link', async () => {
    const raw = rawAvalanche('hakuba') as Record<string, unknown>;
    raw.status = 'none_in_season';
    raw.message = 'No bulletin in the open data for this massif at the moment.';
    const el = await mount(Promise.resolve(validateAvalancheFile(raw)));
    expect(text(el)).toContain('No bulletin in the open data');
    expect(el.querySelector('a.av-link-main')).not.toBeNull();
  });
});

describe('recent snow and wind', () => {
  it('is a separate labelled block with new snow and the maximum wind, the design caveat, and no wind-loaded line', async () => {
    const d = structuredClone(day());
    for (const c of d.cells.filter((x) => x.band === 'top' && x.aspect === 'NE')) c.flags.push('wind_loaded');
    const sec = createAvalancheSection({ avalanche: Promise.resolve(sampleAvalanche('hakuba')), now: () => NOW, modelRun: '2026-11-30T16:00:00Z' });
    sec.setDay(d);
    await sec.ready;
    const block = sec.el.querySelector('.av-recent') as HTMLElement;
    expect(block.querySelector('h3')?.textContent).toBe('Recent snow and wind (our weather-model numbers)');
    expect(RECENT_TITLE).toBe('Recent snow and wind (our weather-model numbers)');
    expect(text(block)).toContain('weather-model numbers');
    expect(text(block)).toContain('forecast made 30 Nov 2026, 16:00 UTC');
    expect(text(block)).toContain(RECENT_CAVEAT);
    expect(RECENT_CAVEAT).toBe('Might be wrong by tens of cm in complex terrain. How much new snow matters depends on weak layers and wind, which no model here knows. Read the official bulletin.');
    expect(block.querySelectorAll('tbody tr')).toHaveLength(3);
    expect([...block.querySelectorAll('thead th')].map((n) => n.textContent)).toEqual(['Height', 'New snow 24 h', 'New snow 72 h']);
    expect(text(block.querySelector('.av-wind') as HTMLElement)).toMatch(/Maximum wind in the day: about \d+\skm\/h from the [A-Z]+/);
    // neither the positive nor the negative form of a wind-loaded statement
    expect(text(block)).not.toMatch(/wind-loaded|loaded|flags no aspect|aspects where/i);
    expect(block.querySelector('.av-windloaded')).toBeNull();
    expect(block.querySelector('.av-danger')).toBeNull();
  });
  it('uses none of the avalanche-forecast words for our own numbers', async () => {
    const sec = createAvalancheSection({ avalanche: Promise.resolve(sampleAvalanche('hakuba')), now: () => NOW });
    sec.setDay(day());
    await sec.ready;
    const block = sec.el.querySelector('.av-recent') as HTMLElement;
    expect(text(block)).not.toMatch(/\b(loading|danger(ous)?|rating|risks?|safe|safety|stable|slabs?)\b/i);
  });
  it('follows the selected day', async () => {
    const sec = createAvalancheSection({ avalanche: Promise.resolve(sampleAvalanche('hakuba')), now: () => NOW });
    const days = sampleResort('val-disere').days;
    sec.setDay(days[3] as Day);
    await sec.ready;
    expect(text(sec.el)).toContain(`for ${dayParts((days[3] as Day).date).long}`);
    sec.setDay(days[5] as Day);
    expect(text(sec.el)).toContain(`for ${dayParts((days[5] as Day).date).long}`);
  });
});

describe('failure', () => {
  it('a rejected load shows the failure message and the standing line, never an empty section', async () => {
    const el = await mount(Promise.reject(new Error('x')));
    expect(text(el)).toContain(LOAD_FAILED);
    expect(text(el)).toContain(STANDING_LINE);
    expect(el.querySelector('.av-recent')?.children.length ?? 0).toBe(0);
  });
  it('a 404 from the loader ends up as the failure message', async () => {
    const f404: FetchLike = async () => new Response('nope', { status: 404, headers: { 'content-type': 'text/plain' } });
    const el = await mount(loadAvalanche('val-disere', false, f404));
    expect(text(el)).toContain(LOAD_FAILED);
  });
  it('a malformed file ends up as the failure message', async () => {
    const bad: FetchLike = async () => new Response(JSON.stringify({ schema_version: 1, status: 'maybe' }), { status: 200, headers: { 'content-type': 'application/json' } });
    const el = await mount(loadAvalanche('val-disere', false, bad));
    expect(text(el)).toContain(LOAD_FAILED);
  });
});

describe('loading and validation', () => {
  it('loads real data from data/avalanche and sample data from sample-data/avalanche', async () => {
    const seen: string[] = [];
    const f: FetchLike = async (u) => {
      seen.push(u);
      return new Response(JSON.stringify(rawAvalanche('val-disere')), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    await loadAvalanche('val-disere', false, f);
    await loadAvalanche('val-disere', true, f);
    expect(seen[0]).toMatch(/\/data\/avalanche\/val-disere\.json$/);
    expect(seen[1]).toMatch(/\/sample-data\/avalanche\/val-disere\.json$/);
  });
  it('accepts the four sample files', () => {
    for (const id of ['val-disere', 'chamonix', 'hakuba', 'kiroro']) expect(sampleAvalanche(id).resort_id).toBe(id);
  });
  it('rejects level 6, level 2.5, level 0 and an unknown status', () => {
    const withLevel = (level: unknown) => {
      const raw = rawAvalanche('val-disere') as { bulletin: { danger: { by_elevation: { level: unknown }[] } } };
      raw.bulletin.danger.by_elevation[0]!.level = level;
      return raw;
    };
    expect(() => validateAvalancheFile(withLevel(6))).toThrow(/1 to 5/);
    expect(() => validateAvalancheFile(withLevel(2.5))).toThrow(/1 to 5/);
    expect(() => validateAvalancheFile(withLevel(0))).toThrow(/1 to 5/);
    expect(() => validateAvalancheFile(withLevel('2'))).toThrow(/1 to 5/);
    expect(validateAvalancheFile(withLevel(null)).bulletin?.danger.by_elevation[0]?.level).toBeNull();
    const raw = rawAvalanche('val-disere') as Record<string, unknown>;
    raw.status = 'stale';
    expect(() => validateAvalancheFile(raw)).toThrow(/unknown value "stale"/);
  });
  it('rejects a current file without a bulletin and a non-http link', () => {
    const a = rawAvalanche('val-disere') as Record<string, unknown>;
    a.bulletin = null;
    expect(() => validateAvalancheFile(a)).toThrow(/needs a bulletin/);
    const b = rawAvalanche('hakuba') as Record<string, unknown>;
    b.official_url = 'javascript:alert(1)';
    expect(() => validateAvalancheFile(b)).toThrow(/http/);
  });
});

describe('standing disclaimer, load failure and unreadable bulletins', () => {
  it('shows the design 06 section 1 disclaimer word for word in every state', async () => {
    expect(STANDING_LINE).toBe(STANDING_DISCLAIMER);
    for (const id of ['val-disere', 'chamonix', 'hakuba', 'kiroro']) expect(text(await mountId(id))).toContain(STANDING_DISCLAIMER);
    expect(STANDING_DISCLAIMER).toContain('Carry rescue equipment, and do not travel in avalanche terrain without training. A high powder score is never a reason to go.');
  });
  it('always shows the published maximum, also when there is only one elevation row', async () => {
    const raw = rawAvalanche('val-disere') as { bulletin: { danger: { max: number; by_elevation: unknown[] } } };
    raw.bulletin.danger.max = 3;
    raw.bulletin.danger.by_elevation = [raw.bulletin.danger.by_elevation[1]];
    const el = await mount(Promise.resolve(validateAvalancheFile(raw)));
    const max = el.querySelector('.av-danger dd.av-max');
    expect(max?.textContent).toBe('3 considerable');
    expect(max?.previousElementSibling?.textContent).toBe('Highest level');
  });
  it('a current bulletin with no published maximum is unreadable: failure state, official link, no rating', async () => {
    const raw = rawAvalanche('val-disere') as { bulletin: { danger: { max: number | null } } };
    raw.bulletin.danger.max = null;
    expect(() => validateAvalancheFile(raw)).toThrow(/maximum/);
    const el = await mount(loadAvalanche('val-disere', false, async () => new Response(JSON.stringify(raw), { status: 200, headers: { 'content-type': 'application/json' } })), NOW);
    expect(text(el)).toContain(LOAD_FAILED);
    expect(el.querySelector('.av-danger')).toBeNull();
  });
  it('a level above the published maximum is unreadable too', async () => {
    const raw = rawAvalanche('val-disere') as { bulletin: { danger: { max: number } } };
    raw.bulletin.danger.max = 1;
    expect(() => validateAvalancheFile(raw)).toThrow();
  });
  it('failure: says it does not mean there is none, links the official page for French resorts, offers a retry', async () => {
    let calls = 0;
    const retry = async () => {
      calls += 1;
      return sampleAvalanche('hakuba');
    };
    const sec = createAvalancheSection({ avalanche: Promise.reject(new Error('x')), now: () => NOW, region: 'french-alps', retry });
    await sec.ready;
    const t = text(sec.el);
    expect(t).toContain('That does not mean there is none.');
    expect(sec.el.querySelector('[role=alert]')).not.toBeNull();
    expect(sec.el.querySelector('a.av-link-main')?.getAttribute('href')).toBe('https://meteofrance.com/meteo-montagne');
    (sec.el.querySelector('button.av-retry') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(1);
    expect(sec.el.querySelector('.av-load-failed')).toBeNull();
    expect(sec.el.querySelector('.av-message')).not.toBeNull();
  });
  it('failure without a known official page says so instead of inventing a link', async () => {
    const el = await mount(Promise.reject(new Error('x')));
    expect(el.querySelector('a')).toBeNull();
    expect(text(el)).toContain('Check local sources before you go.');
  });
  it('re-checks when the bulletin runs out while the tab stays open', async () => {
    let now = NOW;
    const sec = createAvalancheSection({ avalanche: Promise.resolve(sampleAvalanche('val-disere')), now: () => now });
    await sec.ready;
    expect(text(sec.el)).toContain('considerable');
    now = Date.parse('2026-12-02T00:00:00Z');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(outsideDetails(sec.el)).not.toMatch(/considerable/);
    expect(text(sec.el)).toContain('No current official bulletin is loaded here.');
    sec.destroy();
  });
  it('heading levels step down one at a time', async () => {
    for (const id of ['val-disere', 'chamonix']) {
      const el = await mountId(id);
      const levels = [...el.querySelectorAll('h2, h3, h4, h5')].map((n) => Number(n.tagName[1]));
      levels.reduce((prev, l) => {
        expect(l - prev).toBeLessThanOrEqual(1);
        return l;
      }, 2);
    }
  });
});
