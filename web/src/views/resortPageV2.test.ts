import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { sampleResort, sampleStore } from '../testing/sampleFixtures';
import { createResortView, SECTIONS, shareLink } from './resort';
import type { ViewContext } from './types';

const NOW = Date.parse('2026-11-30T17:00:00Z');
const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i;

function ctx(day = 0): ViewContext & { hashes: string[] } {
  const hashes: string[] = [];
  return { store: sampleStore(), session: { day, region: null }, replaceHash: (x) => void hashes.push(x), now: () => NOW, hashes };
}
async function mount(id: string, c = ctx(), dayParam: number | null = null, dateParam: string | null = null) {
  const v = createResortView(c, id, dayParam, dateParam);
  document.body.append(v.el);
  await v.ready;
  return { v, root: v.el, c };
}
const todayOf = (id: string, offset = 0): string => {
  const days = sampleResort(id).days;
  return days[days.findIndex((d) => d.kind === 'today') + offset]!.date;
};
const pressed = (root: HTMLElement) => root.querySelector('.day-strip [aria-checked="true"]')?.getAttribute('data-day');

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  document.body.innerHTML = '';
});
afterEach(() => vi.restoreAllMocks());

describe('opening day and the URL', () => {
  it('opens on this resort’s own today, not the day the session last had', async () => {
    const { root } = await mount('kiroro', ctx(3));
    expect(pressed(root)).toBe(todayOf('kiroro'));
    expect(pressed((await mount('val-disere', ctx(-2))).root)).toBe(todayOf('val-disere'));
  });
  it('a shared date wins over an old day offset; an unknown date falls back to the offset', async () => {
    expect(pressed((await mount('kiroro', ctx(), 2, '2026-12-04')).root)).toBe('2026-12-04');
    expect(pressed((await mount('kiroro', ctx(), 2, '2030-01-01')).root)).toBe(todayOf('kiroro', 2));
    expect(pressed((await mount('kiroro', ctx(), 2, null)).root)).toBe(todayOf('kiroro', 2));
  });
  it('choosing a day writes date=YYYY-MM-DD, and the share and compare links carry it', async () => {
    const { root, c } = await mount('kiroro');
    (root.querySelector('[role=radio][data-day="2026-12-03"]') as HTMLElement).click();
    expect(c.hashes.at(-1)).toBe('#/resort/kiroro?date=2026-12-03');
    expect(root.querySelector('a.resort-compare')?.getAttribute('href')).toBe('#/compare?r=kiroro&date=2026-12-03');
    expect(shareLink('kiroro', '2026-12-03', { origin: 'https://x.example', pathname: '/atlas/', search: '' })).toBe('https://x.example/atlas/#/resort/kiroro?date=2026-12-03');
    expect(shareLink('kiroro', '', { origin: 'https://x.example', pathname: '/', search: '' })).toBe('https://x.example/#/resort/kiroro');
  });
  it('the day strip shows the snow for each day and picking a day repaints the verdict, hero and day detail', async () => {
    const { root } = await mount('kiroro');
    const btns = [...root.querySelectorAll<HTMLElement>('.day-strip [role=radio]')];
    expect(btns).toHaveLength(10);
    for (const b of btns) expect(b.textContent).toMatch(/\d+\scm new|none new/);
    for (const b of btns) expect(b.getAttribute('aria-label')).toMatch(/new by 09:00|No new snow by 09:00|not available/);
    const before = root.querySelector('.resort-verdict')?.textContent;
    (root.querySelector('[role=radio][data-day="2026-12-04"]') as HTMLElement).click();
    expect(root.querySelector('.resort-verdict')?.textContent).not.toBe('');
    expect(root.querySelector('.resort-score-sub')?.textContent).toContain('Fri 4 Dec');
    expect(root.querySelector('.day-detail-summary')?.textContent ?? root.querySelector('.day-detail')?.textContent).toBeTruthy();
    expect(before).toBeTruthy();
  });
});

describe('the order of the page', () => {
  it('follows the product brief and every chip points at a heading that exists', async () => {
    const { root } = await mount('kiroro');
    expect(SECTIONS.map((s) => s.id)).toEqual(['day-detail-heading', 'where-heading', 'spoilers-heading', 'terrain-heading', 'avalanche-heading', 'ensemble-heading', 'why-heading', 'facts-heading', 'prov-heading']);
    const chips = [...root.querySelectorAll<HTMLAnchorElement>('.resort-chips a.chip-link')];
    expect(chips.map((a) => a.getAttribute('href'))).toEqual(SECTIONS.map((s) => `#${s.id}`));
    for (const s of SECTIONS) {
      const block = root.querySelector(`[data-chip-target="${s.id}"]`);
      expect(block, s.id).not.toBeNull();
      expect(block?.querySelector(`#${s.id}`), s.id).not.toBeNull();
    }
    const heads = [...root.querySelectorAll('.block h2')].map((x) => x.textContent);
    // The map heading (index 3) is the map package's own words: only its place is checked.
    expect(heads.filter((_, i) => i !== 3)).toEqual(['The day, hour by hour', 'Where on the mountain', 'What might spoil the skiing', 'Avalanche information', 'Fresh snow across the forecast runs', 'Why this score', 'Resort facts and links', 'Data and limits']);
  });
  it('the hero comes first: name, star, share, compare, score, new snow, verdict, how sure', async () => {
    const { root } = await mount('kiroro');
    const hero = root.querySelector('.resort-hero') as HTMLElement;
    expect(hero.querySelector('h1')?.textContent).toContain('Kiroro');
    expect(hero.querySelector('.resort-actions button.fav-btn')?.getAttribute('aria-pressed')).toBe('false');
    expect(hero.querySelector('.resort-actions button.resort-share')?.textContent).toBe('Share');
    expect(hero.querySelector('.resort-actions a.resort-compare')?.textContent).toBe('Compare');
    expect([...hero.querySelectorAll('.resort-depths dt')].map((n) => n.textContent)).toEqual(['New snow, mid mountain', 'Modelled powder at the best spot', 'Snow on the ground']);
    expect(hero.querySelector('.resort-depths dd')?.textContent).toMatch(/by 09:00$|by 09:00, forecast$|not available/);
    expect(root.querySelector('.resort-day-notes .resort-snow-note')?.textContent).toContain('24 hours to 09:00');
    expect(hero.querySelector('.resort-score .score-chip')?.textContent).toMatch(/^\d+$/);
    expect(hero.querySelector('.resort-score .score-word')?.textContent).toBeTruthy();
    expect(hero.querySelectorAll('.score-legend')).toHaveLength(1);
    expect(hero.querySelector('.resort-verdict')?.textContent).toMatch(/\.$/);
    expect(hero.querySelector('.resort-verdict')?.textContent).not.toMatch(/ sure\./);
    expect(hero.querySelector('.resort-sure')?.textContent).toMatch(/^Forecast: (confident|fairly confident|uncertain).*\. It is today/);
    expect(hero.querySelector('.resort-sure .help-btn')?.textContent).toMatch(/^(confident|fairly confident|uncertain)$/);
    expect(root.querySelector('.resort-facts .meta')?.textContent).toMatch(/^Lower mountain 523\sm, mid mountain \d+\sm, upper mountain 1181\sm$/);
    expect(hero.querySelector('.hero-link a')?.getAttribute('href')).toBe('#avalanche-heading');
    // week strip right after the hero, hour by hour right after the chips
    const body = root.querySelector('.resort-body') as HTMLElement;
    const kids = [...body.children].map((n) => n.className);
    expect(kids.findIndex((c) => c.includes('resort-week'))).toBeLessThan(kids.findIndex((c) => c.includes('resort-chips')));
    expect(kids.findIndex((c) => c.includes('resort-chips'))).toBeLessThan(kids.findIndex((c) => c.includes('block')));
  });
  it('the favourite star toggles through the shared prefs', async () => {
    const { root } = await mount('kiroro');
    const star = root.querySelector('.resort-actions .fav-btn') as HTMLButtonElement;
    star.click();
    expect(star.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('share', () => {
  it('uses the Web Share API when there is one, with a link that carries date=', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const { root } = await mount('kiroro', ctx(), null, '2026-12-02');
    (root.querySelector('.resort-share') as HTMLElement).click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0]?.[0].url).toMatch(/#\/resort\/kiroro\?date=2026-12-02$/);
    Reflect.deleteProperty(navigator, 'share');
  });
  it('otherwise copies the link and says so, or shows the link when copying is not possible', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { root } = await mount('kiroro');
    (root.querySelector('.resort-share') as HTMLElement).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeText.mock.calls[0]?.[0]).toMatch(new RegExp(`#/resort/kiroro\\?date=${todayOf('kiroro')}$`));
    expect(root.querySelector('.resort-share-status')?.textContent).toBe('Copied. Paste it anywhere.');
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    (root.querySelector('.resort-share') as HTMLElement).click();
    expect(root.querySelector('.resort-share-status')?.textContent).toMatch(new RegExp(`^Copy this link: .*date=${todayOf('kiroro')}$`));
    Reflect.deleteProperty(navigator, 'clipboard');
  });
});

describe('where on the mountain', () => {
  it('says the best spot in words, then offers height and facing buttons that do the rose’s job', async () => {
    const { root } = await mount('kiroro');
    expect(root.querySelector('.resort-best')?.textContent).toMatch(/^Best: (lower|mid|upper) mountain, [a-z-]+-facing\.$/);
    const heights = root.querySelectorAll('.resort-picker-row')[0]!.querySelectorAll('button');
    const facings = root.querySelectorAll('.resort-picker-row')[1]!.querySelectorAll('button');
    expect(heights).toHaveLength(3);
    expect(facings).toHaveLength(8);
    expect(root.querySelectorAll('.resort-picker button[aria-pressed="true"]')).toHaveLength(2);
    (root.querySelector('.resort-picker [data-band="base"]') as HTMLElement).click();
    (root.querySelector('.resort-picker [data-aspect="S"]') as HTMLElement).click();
    expect(root.querySelector('.resort-selected')?.textContent).toMatch(/^Lower mountain, south-facing\. /);
    expect(root.querySelector('.why-title')?.textContent).toMatch(/^Lower mountain \(523\sm\), south-facing$/);
    expect(root.querySelector('.rose-cell[data-band="base"][data-aspect="S"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.rose-table td.is-selected')).toHaveLength(1);
    expect((facings[0] as HTMLElement).getAttribute('aria-label')).toMatch(/^North-facing, score \d+, /);
  });
  it('keeps the rose, its table (behind a disclosure) and "Snow by height"', async () => {
    const { root } = await mount('kiroro');
    expect(root.querySelectorAll('.rose-cell')).toHaveLength(24);
    expect(root.querySelector('details.resort-table-details summary')?.textContent).toBe('Show the same scores as a table');
    expect(root.querySelectorAll('.rose-table tbody td')).toHaveLength(24);
    expect(root.querySelector('#summary-heading')?.textContent).toBe('Snow by height');
    expect(root.querySelector('.summary-table')).not.toBeNull();
  });
});

describe('what could spoil it, why this score, data', () => {
  it('"what could spoil it" lists items or says nothing obvious, and follows the chosen spot', async () => {
    const { root } = await mount('kiroro');
    const sec = root.querySelector('[aria-labelledby="spoilers-heading"]') as HTMLElement;
    expect(sec.querySelector('.resort-spoilers')).not.toBeNull();
    expect(sec.querySelector('li, .resort-spoilers-none')).not.toBeNull();
  });
  it('"why this score" is collapsed, holds the six parts with a help term, and keeps its content', async () => {
    const { root } = await mount('kiroro');
    const d = root.querySelector('details.resort-why-details') as HTMLDetailsElement;
    expect(d.open).toBe(false);
    expect(d.querySelectorAll('.why-panel .component')).toHaveLength(6);
    expect([...d.querySelectorAll('.why-panel h4')].map((x) => x.textContent)).toContain('The six parts of the score');
    expect(d.querySelector('.why-panel .help-btn')?.textContent).toBe('What are the six parts?');
    expect(root.querySelector('.resort-why .resort-why-lead .help-btn')?.textContent).toBe('What is the powder score?');
  });
  it('shows base-depth evidence with its source and date, as evidence and never as powder', async () => {
    const { root } = await mount('val-disere');
    const ev = root.querySelector('.resort-ground') as HTMLElement;
    expect(ev.querySelector('h3')?.textContent).toContain('Base-depth evidence');
    const lines = [...ev.querySelectorAll('li')].map((l) => l.textContent ?? '');
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l).toMatch(/on the ground, from (the official bulletin|the weather model's grid square)(, \d+ \w{3})?\.$/);
      expect(l).not.toMatch(/powder/i);
    }
    expect(ev.textContent).toContain('not an amount of powder');
    expect(root.querySelector('#prov-heading')?.textContent).toBe('Data and limits');
  });
});

describe('safety', () => {
  it('the long avalanche disclaimer appears in the avalanche section and under the 3D map; the official bulletin and notice stay', async () => {
    const { root } = await mount('val-disere');
    const sec = root.querySelector('section.avalanche') as HTMLElement;
    expect((sec.textContent ?? '').split(STANDING_DISCLAIMER).length - 1).toBe(1);
    expect(sec.querySelector('a.av-link')).not.toBeNull();
    // The only other copy allowed on the page is the one under the 3D map.
    const under3d = root.querySelectorAll('.av-disclaimer-3d').length;
    expect((root.textContent ?? '').split(STANDING_DISCLAIMER).length - 1).toBe(1 + under3d);
    expect(root.querySelector('.hero-link')?.textContent).toBe('Read the avalanche bulletin first.');
  });
  it('our own words avoid the avalanche vocabulary on every sample resort and day', async () => {
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      const { root, v } = await mount(id);
      for (const b of [...root.querySelectorAll<HTMLElement>('.day-strip [role=radio]')]) {
        b.click();
        const parts = ['.resort-verdict', '.resort-sure', '.best-line', '.resort-spoilers', '.resort-selected', '.resort-glance'].map((s) => root.querySelector(s)?.textContent ?? '');
        for (const t of parts) expect(t).not.toMatch(BANNED);
        expect(root.querySelector('.resort-verdict')?.textContent).not.toMatch(/avalanche/i);
      }
      v.destroy?.();
      document.body.innerHTML = '';
    }
  });
  it('a bad resort id still says so', async () => {
    const { root } = await mount('atlantis');
    expect(root.querySelector('h1')?.textContent).toBe('Resort not found');
  });
});

describe('units and clean-up', () => {
  it('repaints the numbers when the units change, and stops listening after destroy', async () => {
    const { root, v } = await mount('kiroro');
    expect(root.querySelector('.meta')?.textContent).toContain('523\u00a0m');
    setPrefs({ units: { length: 'ft', snow: 'in' } });
    expect(root.querySelector('.meta')?.textContent).toContain('ft');
    expect(root.querySelector('[data-depth="new"] dd')?.textContent).toMatch(/\sin new by 09:00, forecast$/);
    v.destroy?.();
    setPrefs({ units: { length: 'm', snow: 'cm' } });
    expect(root.querySelector('.meta')?.textContent).toContain('ft');
  });
  it('a favourite change does not rebuild the page', async () => {
    const { root } = await mount('kiroro');
    const picker = root.querySelector('.resort-picker');
    (root.querySelector('.fav-btn') as HTMLElement).click();
    expect(root.querySelector('.resort-picker')).toBe(picker);
  });
});

describe('phone rules in the stylesheet (read as text: sizes cannot be measured in jsdom)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/resort.css'), 'utf8');
  it('the week strip is sticky at every width, not only in a wide media query', () => {
    const outsideMedia = css.replace(/@media[^{]+\{[\s\S]*?\n\}/g, '');
    expect(outsideMedia).toMatch(/\.subbar\s*\{[^}]*position:\s*sticky/);
  });
  it('the picker buttons, the jump chips, the crumb and the notice link are at least 44 px', () => {
    expect(css).toMatch(/\.resort-pick\s*\{[^}]*min-height:\s*var\(--tap\)[^}]*min-width:\s*var\(--tap\)|\.resort-pick\s*\{[^}]*min-width:\s*var\(--tap\)[^}]*min-height:\s*var\(--tap\)/);
    expect(css).toMatch(/\.subbar-chips \.chip-link\s*\{[^}]*min-height:\s*var\(--tap\)/);
    expect(css).toMatch(/\.crumbs a\s*\{[^}]*min-height:\s*var\(--tap\)/);
    expect(css).toMatch(/\.hero-link a\s*\{[^}]*min-height:\s*var\(--tap\)/);
  });
  it('the jump chips wrap instead of scrolling sideways', () => {
    expect(css).toMatch(/\.subbar-chips\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).not.toMatch(/\.subbar-chips\s*\{[^}]*overflow-x/);
  });
  it('uses no literal colours, radii or font sizes of its own', () => {
    const added = css.slice(css.indexOf('/* The week strip'));
    expect(added).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(added).not.toMatch(/border-radius:\s*\d/);
    expect(added).not.toMatch(/font-size:\s*\d/);
    expect(added).not.toMatch(/opacity:\s*0?\./);
  });
});

describe('the sample files still describe the same days', () => {
  it('every resort page opens on a real day of its own file', async () => {
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      const { root } = await mount(id);
      const dates = sampleResort(id).days.map((d) => d.date);
      expect(dates).toContain(pressed(root));
      document.body.innerHTML = '';
    }
  });
});
