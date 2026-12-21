import { describe, expect, it } from 'vitest';
import { createTabBar, markTab } from './tabBar';

describe('createTabBar', () => {
  it('is its own landmark, distinct from the header nav, and marks the current tab', () => {
    const bar = createTabBar([
      { id: 'home', label: 'Best snow', href: '#/' },
      { id: 'resorts', label: 'Resorts', href: '#/resorts' },
    ]);
    expect(bar.getAttribute('aria-label')).not.toBe('Main');
    expect([...bar.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#/', '#/resorts']);
    markTab(bar, 'resorts');
    expect(bar.querySelector('a[aria-current="page"]')?.textContent).toBe('Resorts');
    markTab(bar, null);
    expect(bar.querySelector('[aria-current]')).toBeNull();
  });
});
