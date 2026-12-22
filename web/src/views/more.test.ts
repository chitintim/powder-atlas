import { describe, expect, it } from 'vitest';
import { createMoreView, MORE_LINKS } from './more';

const env = { store: null, session: { day: 0, region: null }, replaceHash: () => undefined };

describe('More page', () => {
  it('has a heading, a link with a note for each place, and the settings, with no forecast loaded', () => {
    const view = createMoreView(env);
    expect(view.title).toBe('More');
    expect(view.el.querySelector('h1#page-heading')?.textContent).toBe('More');
    const links = [...view.el.querySelectorAll<HTMLAnchorElement>('a.more-link')];
    expect(links).toHaveLength(MORE_LINKS.length);
    expect(links.map((a) => a.querySelector('.more-title')?.textContent)).toEqual(['The geeky stuff', 'Is it any good?', 'Avalanche information', 'Where the data comes from', 'About powder-atlas']);
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^#\/(model(\?s=good)?|about(\?s=(avalanche|data))?)$/);
      expect(a.querySelector('.more-note')?.textContent?.length).toBeGreaterThan(10);
    }
    expect(view.el.querySelector('section.more-settings h2')?.textContent).toBe('Settings');
    expect(view.el.querySelector('.more-settings .prefs-control')).not.toBeNull();
  });
  it('does not use the avalanche-forecast words in its own text', () => {
    const el = createMoreView(env).el;
    const text = [...el.querySelectorAll('h1, h2, .lede, .more-list')].map((n) => n.textContent).join(' ');
    expect(text).not.toMatch(/\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i);
  });
});
