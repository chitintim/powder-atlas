import { describe, expect, it } from 'vitest';
import { createTabBar, hideTabBarWhileTyping, markTab, TAB_ICONS } from './tabBar';

const ITEMS = [
  { id: 'home', label: 'Best snow', href: '#/', icon: 'snow' },
  { id: 'resorts', label: 'Resorts', href: '#/resorts', icon: 'mountain' },
  { id: 'trip', label: 'Trips', href: '#/trip', icon: 'trip' },
  { id: 'more', label: 'More', href: '#/more', icon: 'more' },
];

describe('createTabBar', () => {
  it('is its own landmark, distinct from the header nav, and marks the current tab', () => {
    const bar = createTabBar(ITEMS);
    expect(bar.getAttribute('aria-label')).not.toBe('Main');
    expect([...bar.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#/', '#/resorts', '#/trip', '#/more']);
    markTab(bar, 'resorts');
    expect(bar.querySelector('a[aria-current="page"]')?.textContent).toBe('Resorts');
    markTab(bar, null);
    expect(bar.querySelector('[aria-current]')).toBeNull();
  });
  it('draws a hidden icon per item, and the link text is the label alone', () => {
    const bar = createTabBar([...ITEMS, { id: 'x', label: 'Plain', href: '#/x' }]);
    const links = [...bar.querySelectorAll('a')];
    expect(links.map((a) => a.textContent)).toEqual(['Best snow', 'Resorts', 'Trips', 'More', 'Plain']);
    expect(links.map((a) => a.querySelector('svg.tabbar-icon') !== null)).toEqual([true, true, true, true, false]);
    expect(bar.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(Object.keys(TAB_ICONS)).toEqual(['snow', 'mountain', 'trip', 'more']);
  });
  it('hides while a text field is focused and comes back after', () => {
    const bar = createTabBar(ITEMS);
    const input = document.createElement('input');
    document.body.append(bar, input);
    const undo = hideTabBarWhileTyping(bar);
    input.focus();
    expect(bar.classList.contains('is-typing')).toBe(true);
    input.blur();
    expect(bar.classList.contains('is-typing')).toBe(false);
    undo();
    input.focus();
    expect(bar.classList.contains('is-typing')).toBe(false);
    bar.remove();
    input.remove();
  });
});
