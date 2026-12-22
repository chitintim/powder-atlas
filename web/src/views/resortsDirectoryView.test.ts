import { beforeEach, describe, expect, it } from 'vitest';
import { getPrefs, reloadPrefs, toggleFavourite } from '../lib/prefs';
import type { Session } from '../state';
import { sampleStore } from '../testing/sampleFixtures';
import { countText, createResortsView } from './resortsDirectory';

function mount(q: string | null = null) {
  const hashes: string[] = [];
  const session: Session = { day: 0, region: null };
  const view = createResortsView({ store: sampleStore(), session, replaceHash: (x) => hashes.push(x) }, { q });
  document.body.replaceChildren(view.el);
  const input = view.el.querySelector('input') as HTMLInputElement;
  const type = (t: string) => {
    input.value = t;
    input.dispatchEvent(new Event('input'));
  };
  const names = () => [...view.el.querySelectorAll('.resorts-name')].map((n) => n.firstChild?.textContent);
  return { view, el: view.el, hashes, input, type, names };
}

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('countText', () => {
  it('counts the resorts, and the matches when searching', () => {
    expect(countText(36, 36, '')).toBe('36 resorts');
    expect(countText(1, 1, '')).toBe('1 resort');
    expect(countText(2, 36, 'val')).toBe('2 of 36 resorts match “val”');
  });
});

describe('Resorts directory', () => {
  it('has the title, a search box, a count and the resorts A to Z in region groups', () => {
    const { el, view } = mount();
    expect(view.title).toBe('Resorts');
    expect(el.querySelector('h1')?.textContent).toBe('Resorts');
    expect(el.querySelector('input[type=search]')).not.toBeNull();
    expect(el.querySelector('.resorts-count')?.textContent).toBe('4 resorts');
    const groups = [...el.querySelectorAll('.resorts-group-title')].map((g) => g.firstChild?.textContent);
    expect(groups).toEqual(['Hokkaido', 'Nagano & Niigata', 'French Alps']);
    const french = [...el.querySelectorAll('.resorts-group')][2] as HTMLElement;
    const frenchNames = [...french.querySelectorAll('.resorts-name')].map((n) => n.textContent ?? '');
    expect([...frenchNames].sort((a, b) => a.localeCompare(b))).toEqual(frenchNames);
  });

  it('shows today’s score chip, the region and a star for each resort', () => {
    const { el } = mount();
    const row = el.querySelector('.resorts-item[data-resort-id="kiroro"]') as HTMLElement;
    expect(row.querySelector('.score-chip')?.textContent).toMatch(/^\d+$/);
    expect(row.querySelector('.resorts-meta')?.textContent).toMatch(/^Hokkaido · Today /);
    expect(row.querySelector('.resorts-link')?.getAttribute('href')).toBe('#/resort/kiroro');
    expect(row.querySelector('.fav-btn')).not.toBeNull();
    expect(row.querySelector('.resorts-link .fav-btn')).toBeNull();
  });

  it('starts from q, searches as you type, and writes q to the address', () => {
    const { el, hashes, type, names, input } = mount('kiro');
    expect(input.value).toBe('kiro');
    expect(el.getAttribute('data-query')).toBe('kiro');
    expect(names()).toEqual(['Kiroro']);
    expect(el.querySelector('.resorts-count')?.textContent).toBe('1 of 4 resorts match “kiro”');
    type('french alps');
    expect(names().length).toBe(2);
    expect(hashes.at(-1)).toBe('#/resorts?q=french%20alps');
    type('');
    expect(hashes.at(-1)).toBe('#/resorts');
    expect(names()).toHaveLength(4);
  });

  it('says plainly when nothing matches and offers a clear button', () => {
    const { el, hashes, names } = mount('zzzz');
    expect(el.querySelector('.resorts-empty')?.textContent).toContain('No resort matches “zzzz”');
    const clear = el.querySelector('.resorts-clear') as HTMLButtonElement;
    expect(clear.textContent).toBe('Clear search');
    clear.click();
    expect(hashes.at(-1)).toBe('#/resorts');
    expect(names()).toHaveLength(4);
    expect(el.querySelector('.resorts-empty')).toBeNull();
  });

  it('puts My resorts first, and keeps them when starred or un-starred', () => {
    const { el } = mount();
    expect(el.querySelector('.resorts-hint')?.textContent).toContain('Tap the star');
    (el.querySelector('.resorts-item[data-resort-id="kiroro"] .fav-btn') as HTMLElement).click();
    expect(getPrefs().favourites).toEqual(['kiroro']);
    const titles = [...el.querySelectorAll('.resorts-group-title')].map((g) => g.firstChild?.textContent);
    expect(titles[0]).toBe('My resorts');
    expect(el.querySelectorAll('.resorts-group')[0]?.querySelectorAll('.resorts-item')).toHaveLength(1);
    toggleFavourite('kiroro');
    expect([...el.querySelectorAll('.resorts-group-title')].map((g) => g.firstChild?.textContent)[0]).toBe('Hokkaido');
  });

  it('stops listening to favourites once destroyed', () => {
    const { view, el } = mount();
    view.destroy?.();
    toggleFavourite('kiroro');
    expect(el.querySelector('.resorts-group-title')?.firstChild?.textContent).toBe('Hokkaido');
  });
});
