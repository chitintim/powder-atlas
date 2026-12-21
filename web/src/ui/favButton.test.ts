import { beforeEach, describe, expect, it } from 'vitest';
import { isFavourite, reloadPrefs, toggleFavourite } from '../lib/prefs';
import { createFavButton } from './favButton';

describe('createFavButton', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
  });
  it('toggles the favourite, labels itself, and follows changes made elsewhere', () => {
    const btn = createFavButton('kiroro', 'Kiroro');
    document.body.append(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe('Add Kiroro to my resorts');
    btn.click();
    expect(isFavourite('kiroro')).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.getAttribute('aria-label')).toBe('Remove Kiroro from my resorts');
    toggleFavourite('kiroro');
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });
});
