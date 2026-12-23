import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResortMeta } from '../data/resortMeta';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { createResortFacts, FACTS_ATTRIBUTION, FACTS_FAILED, FACTS_SOURCE, FACTS_SPARSE } from './resortFacts';

const meta = (coverage: 'good' | 'sparse' = 'good'): ResortMeta => ({
  facts: {
    base_m: 300,
    top_m: 1200,
    vertical_m: 900,
    lifts: { total: 5, gondola: 1, chairlift: 4, drag: 0, other: 0 },
    runs: { count: 23, length_km: 40.2, longest_km: 4.6, longest_name: 'Long Road' },
    difficulty_share: { easy: 0.3, intermediate: 0.4, advanced: 0.3, expert: 0 },
    facing_share: { N: 0.5, NE: 0.2, E: 0.1, SE: 0, S: 0, SW: 0, W: 0.1, NW: 0.1 },
    facing_text: 'Most runs face north.',
    high_share: null,
    coverage,
  },
  links: [
    { kind: 'piste_map', url: 'https://a.example/map', label: 'm', lang: 'en', blocked: false },
    { kind: 'webcams', url: 'https://a.example/cam', label: 'c', lang: 'ja', blocked: false },
    { kind: 'official', url: 'https://a.example/', label: 'o', lang: 'en', blocked: true },
  ],
});

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  document.body.innerHTML = '';
});

describe('resort facts and links', () => {
  it('asks for nothing until wanted, then shows the numbers with their source and attribution', async () => {
    const load = vi.fn(async () => meta());
    const s = createResortFacts({ id: 'x', load });
    document.body.append(s.el);
    expect(load).not.toHaveBeenCalled();
    expect(s.el.querySelector('h2')?.textContent).toBe('Resort facts and links');
    await s.load();
    await s.load();
    expect(load).toHaveBeenCalledTimes(1);
    const t = s.el.textContent!;
    for (const part of [FACTS_SOURCE, FACTS_ATTRIBUTION, '900\u00a0m of vertical', '5: 1 gondola, 4 chairlifts', '23, 40.2\u00a0km in all. Longest: Long Road, 4.6\u00a0km', 'Most runs face north.']) expect(t).toContain(part);
    expect(t).not.toContain(FACTS_SPARSE);
    setPrefs({ units: { length: 'ft' } });
    s.refresh();
    expect(s.el.textContent).toContain('mi in all');
  });
  it('lists outside links in order, marked as leaving the site, with the language when not English', async () => {
    const s = createResortFacts({ id: 'x', load: async () => meta() });
    await s.load();
    const links = [...s.el.querySelectorAll<HTMLAnchorElement>('.fact-links a')];
    expect(links.map((a) => a.dataset.kind)).toEqual(['official', 'webcams', 'piste_map']);
    for (const a of links) {
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer');
      expect(a.textContent).toContain('another site');
    }
    expect(links[1]!.textContent).toContain('(in Japanese)');
    expect(links[0]!.textContent).not.toContain('(in ');
    expect(s.el.textContent).toContain('We don’t know what is open today: the resort does.');
  });
  it('says when few runs are mapped', async () => {
    const s = createResortFacts({ id: 'x', load: async () => meta('sparse') });
    await s.load();
    expect(s.el.textContent).toContain(FACTS_SPARSE);
  });
  it('says the facts could not be loaded and can try again', async () => {
    const load = vi.fn<(id: string) => Promise<ResortMeta | null>>().mockResolvedValueOnce(null).mockResolvedValue(meta());
    const s = createResortFacts({ id: 'x', load });
    document.body.append(s.el);
    await s.load();
    expect(s.el.querySelector('[role=alert]')?.textContent).toBe(FACTS_FAILED);
    (s.el.querySelector('.load-retry') as HTMLElement).click();
    await s.load();
    expect(load).toHaveBeenCalledTimes(2);
    expect(s.el.querySelector('.fact-list')).not.toBeNull();
  });
});
