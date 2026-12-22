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

describe('the home map on a phone sits behind the Map switch, near the top', () => {
  it('starts closed; the score caption and colour legend are not inside the map pane at all', async () => {
    const root = await mountHome();
    const pane = root.querySelector('.map-pane') as HTMLElement;
    expect(pane.classList.contains('is-open')).toBe(false);
    expect(pane.querySelector('#map-body #map')).not.toBeNull();
    // The score words stay on screen with the list whatever the map is doing.
    for (const sel of ['.score-caption', '.legend']) {
      expect(pane.querySelector(sel), sel).toBeNull();
      expect(root.querySelector(`.list-pane ${sel}`), sel).not.toBeNull();
    }
  });
  it('the Map button opens and closes it and keeps its state in aria-pressed', async () => {
    const root = await mountHome();
    const pane = root.querySelector('.map-pane') as HTMLElement;
    const map = root.querySelector('.home-switch [data-view=map]') as HTMLButtonElement;
    expect(map.getAttribute('aria-pressed')).toBe('false');
    map.click();
    expect(pane.classList.contains('is-open')).toBe(true);
    expect(map.getAttribute('aria-pressed')).toBe('true');
    expect((root.querySelector('.home-switch [data-view=list]') as HTMLElement).getAttribute('aria-pressed')).toBe('false');
    (root.querySelector('.home-switch [data-view=list]') as HTMLButtonElement).click();
    expect(pane.classList.contains('is-open')).toBe(false);
    expect(map.getAttribute('aria-pressed')).toBe('false');
  });
  it('the map pane comes before the ranked list in the page, so it is above it on a phone', async () => {
    const root = await mountHome();
    const [pane, list] = [root.querySelector('.home-grid > .map-pane'), root.querySelector('.home-grid > .list-pane')];
    expect(pane).not.toBeNull();
    expect(list).not.toBeNull();
    expect((pane as HTMLElement).compareDocumentPosition(list as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
