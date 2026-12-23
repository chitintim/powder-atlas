import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { sampleStore } from '../testing/sampleFixtures';

// A stand-in for MapLibre: enough surface for createMap and homeMap, no WebGL.
vi.mock('maplibre-gl', () => {
  class FakeMap {
    fitted: unknown[] = [];
    constructor(public options: unknown) {}
    addControl() {}
    on() {}
    fitBounds(...args: unknown[]) {
      this.fitted.push(args);
    }
    remove() {}
  }
  class FakeMarker {
    constructor(public opts: { element: HTMLElement }) {
      this.el = opts.element;
    }
    el: HTMLElement;
    setLngLat() {
      return this;
    }
    addTo() {
      document.getElementById('map')?.append(this.el);
      return this;
    }
    remove() {
      this.el.remove();
    }
  }
  class NavigationControl {}
  return { Map: FakeMap, Marker: FakeMarker, NavigationControl, setWorkerUrl() {} };
});

// The home map loads when it scrolls into view and the browser is idle: both fire at once here.
class ImmediateObserver {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() {
    this.cb([{ isIntersecting: true }]);
  }
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', ImmediateObserver);
vi.stubGlobal('requestIdleCallback', (cb: () => void) => cb());

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

async function mountHome(hash = '#/'): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const app = createApp(root, sampleStore());
  app.render();
  // The map module is imported lazily; wait for its markers.
  for (let i = 0; i < 100 && !root.querySelector('.map-marker'); i++) await new Promise((r) => setTimeout(r, 10));
  await flush();
  return root;
}

describe('home map and list sync', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('draws one marker per resort showing its score number', async () => {
    const root = await mountHome();
    const markers = [...root.querySelectorAll<HTMLElement>('.map-marker')];
    expect(markers).toHaveLength(4);
    const chips = new Map([...root.querySelectorAll('.rank-item')].map((li) => [(li as HTMLElement).dataset.resortId, li.querySelector('.score-chip')?.textContent]));
    for (const m of markers) expect(m.textContent).toBe(chips.get(m.dataset.resortId));
    expect(markers[0]?.getAttribute('aria-label')).toMatch(/: \d+, /);
  });

  it('focusing a list item with the keyboard highlights its marker, blur clears it', async () => {
    const root = await mountHome();
    const item = root.querySelector('.rank-item') as HTMLElement;
    const link = item.querySelector('a') as HTMLElement;
    link.dispatchEvent(new Event('focusin', { bubbles: true }));
    const on = [...root.querySelectorAll<HTMLElement>('.map-marker.is-highlighted')];
    expect(on).toHaveLength(1);
    expect(on[0]?.dataset.resortId).toBe(item.dataset.resortId);
    link.dispatchEvent(new Event('focusout', { bubbles: true }));
    expect(root.querySelectorAll('.map-marker.is-highlighted')).toHaveLength(0);
  });

  it('hovering a marker marks its list item', async () => {
    const root = await mountHome();
    const marker = root.querySelectorAll<HTMLElement>('.map-marker')[1] as HTMLElement;
    marker.dispatchEvent(new Event('mouseenter'));
    const linked = root.querySelectorAll<HTMLElement>('.rank-item.is-linked');
    expect(linked).toHaveLength(1);
    expect(linked[0]?.dataset.resortId).toBe(marker.dataset.resortId);
    marker.dispatchEvent(new Event('mouseleave'));
    expect(root.querySelectorAll('.rank-item.is-linked')).toHaveLength(0);
  });

  it('choosing a region hides the other markers', async () => {
    const root = await mountHome();
    const region = root.querySelector('#home-region') as HTMLSelectElement;
    region.value = 'french-alps';
    region.dispatchEvent(new Event('change', { bubbles: true }));
    const shown = [...root.querySelectorAll<HTMLElement>('.map-marker')].filter((m) => m.style.display !== 'none');
    expect(shown).toHaveLength(2);
  });
});
