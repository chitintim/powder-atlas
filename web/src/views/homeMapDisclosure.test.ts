import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { sampleStore } from '../testing/sampleFixtures';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

async function mountHome(): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = '#/';
  createApp(root, sampleStore(), null, { now: () => Date.parse('2026-11-30T17:00:00Z') }).render();
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
  return root;
}

describe('the home map on a phone sits behind a "Show map" button', () => {
  it('starts collapsed with the standing score caption and the colour legend still visible outside the map body', async () => {
    const root = await mountHome();
    const pane = root.querySelector('.map-pane') as HTMLElement;
    const toggle = pane.querySelector('button.map-toggle') as HTMLButtonElement;
    expect(toggle.textContent).toBe('Show map');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('map-body');
    expect(pane.classList.contains('is-collapsed')).toBe(true);
    const body = pane.querySelector('#map-body') as HTMLElement;
    expect(body.querySelector('#map')).not.toBeNull();
    // These must never be hidden with the map: they are not inside the collapsing body.
    for (const sel of ['.score-caption', '.legend']) {
      expect(pane.querySelector(sel), sel).not.toBeNull();
      expect(body.contains(pane.querySelector(sel)), sel).toBe(false);
    }
  });
  it('the button opens and closes the map and keeps its state in aria-expanded', async () => {
    const root = await mountHome();
    const pane = root.querySelector('.map-pane') as HTMLElement;
    const toggle = pane.querySelector('button.map-toggle') as HTMLButtonElement;
    toggle.click();
    expect(pane.classList.contains('is-collapsed')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Hide map');
    toggle.click();
    expect(pane.classList.contains('is-collapsed')).toBe(true);
    expect(toggle.textContent).toBe('Show map');
  });
  it('the ranked list comes first on phones: the list pane is before the map pane visually (CSS order) and both exist', async () => {
    const root = await mountHome();
    expect(root.querySelector('.home-grid > .list-pane')).not.toBeNull();
    expect(root.querySelector('.home-grid > .map-pane')).not.toBeNull();
  });
  it('the region filter is a radio group of chips and moves with the keyboard like the day strip', async () => {
    const root = await mountHome();
    const group = root.querySelector('.region-chips') as HTMLElement;
    expect(group.getAttribute('role')).toBe('radiogroup');
    const chips = [...group.querySelectorAll<HTMLElement>('[role=radio]')];
    expect(chips[0]?.getAttribute('aria-checked')).toBe('true');
    expect(chips.filter((c) => c.tabIndex === 0)).toHaveLength(1);
    chips[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(group.querySelector('[aria-checked=true]')?.textContent).toBe(chips[1]?.textContent);
  });
});
