import { beforeEach, describe, expect, it } from 'vitest';
import { reloadPrefs } from '../lib/prefs';
import { sampleIndex } from '../testing/sampleFixtures';
import { createSearchBox } from './searchBox';

function mount() {
  const picked: string[] = [];
  const box = createSearchBox(sampleIndex(), (id) => picked.push(id));
  document.body.replaceChildren(box.el);
  const input = box.el.querySelector('input') as HTMLInputElement;
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
  };
  const key = (k: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const options = () => [...box.el.querySelectorAll<HTMLElement>('[role=option]')];
  return { box, input, picked, type, key, options };
}

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('createSearchBox', () => {
  it('lists matches by name and calls onPick with the id', () => {
    const { box, input, picked, type, options } = mount();
    type('kiro');
    const hit = box.el.querySelector('a[data-resort-id="kiroro"]') as HTMLAnchorElement;
    expect(hit).not.toBeNull();
    expect(options()).toHaveLength(1);
    hit.click();
    expect(picked).toEqual(['kiroro']);
    expect(input.value).toBe('');
    box.focus();
    expect(document.activeElement).toBe(input);
  });

  it('is a combobox with a listbox and options that carry region and today’s score', () => {
    const { input, box, type, options } = mount();
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    const list = box.el.querySelector('[role=listbox]') as HTMLElement;
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    type('kiro');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(list.hidden).toBe(false);
    expect(options()[0]?.textContent).toMatch(/Kiroro.*Hokkaido · today \d+, [a-z ]+/);
    expect(options()[0]?.querySelector('.score-chip')).not.toBeNull();
    expect(box.el.querySelector('[role=status]')?.textContent).toBe('1 resort found.');
  });

  it('moves with the arrow keys through aria-activedescendant, wraps, and Enter picks the active one', () => {
    const { input, picked, type, key, options } = mount();
    type('val');
    const found = options();
    expect(found.length).toBeGreaterThan(1);
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(found[0]?.id);
    expect(found[0]?.getAttribute('aria-selected')).toBe('true');
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(found[1]?.id);
    key('ArrowUp');
    key('ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe(found.at(-1)?.id);
    key('Enter');
    expect(picked).toEqual([found.at(-1)?.dataset.resortId]);
  });

  it('Enter without a chosen result picks the first, and does nothing with no results', () => {
    const { picked, type, key } = mount();
    type('zzzz');
    key('Enter');
    expect(picked).toEqual([]);
    type('kiro');
    key('Enter');
    expect(picked).toEqual(['kiroro']);
  });

  it('Escape closes the list, then clears the field', () => {
    const { input, box, type, key } = mount();
    type('kiro');
    key('Escape');
    expect((box.el.querySelector('[role=listbox]') as HTMLElement).hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.value).toBe('kiro');
    key('Escape');
    expect(input.value).toBe('');
  });

  it('tolerates accents, a typo and the local name, and says plainly when nothing matches', () => {
    const { box, type, options } = mount();
    type('Kiroro');
    expect(options().map((o) => o.dataset.resortId)).toContain('kiroro');
    type('kirro');
    expect(options().map((o) => o.dataset.resortId)).toContain('kiroro');
    type('zzzz');
    expect(options()).toHaveLength(0);
    const empty = box.el.querySelector('.search-empty') as HTMLElement;
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toBe('No resort matches “zzzz”.');
    expect(box.el.querySelector('[role=status]')?.textContent).toBe('No resorts found.');
  });

  it('has a clear button and a label for the field', () => {
    const { box, input, type } = mount();
    expect((box.el.querySelector('.search-clear') as HTMLElement).hidden).toBe(true);
    type('kiro');
    const clear = box.el.querySelector('.search-clear') as HTMLButtonElement;
    expect(clear.hidden).toBe(false);
    clear.click();
    expect(input.value).toBe('');
    expect(box.el.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Find a resort');
  });
});
