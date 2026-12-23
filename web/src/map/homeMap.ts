/**
 * The home map: a plain base map (no terrain, no elevation tiles) with a marker per resort, or one bubble per region
 * when zoomed out. Loaded lazily (dynamic import), so the list and resort pages never wait for it. What each marker
 * says is decided in homeMapModel.ts.
 */
import { Map as MapLibreMap, Marker, NavigationControl } from 'maplibre-gl';
import { basemapStyleUrl } from '../config/sources';
import { prefersReducedMotion } from '../lib/motion';
import { boundsOf } from '../lib/regions';
import { prefersDark } from './createMap';
import { markerColours, markerSize, placeBoxes, regionBubbles, type Box, type MapPoint } from './homeMapModel';

export interface HomeMapOptions {
  points: readonly MapPoint[];
  /** A resort marker was tapped. */
  onOpen: (resortId: string) => void;
  /** The pointer or focus moved onto a marker (id) or off it (null). The list uses this to mark its item. */
  onHover?: (resortId: string | null) => void;
  /** The style or a tile failed; `loaded` is false when the base map never appeared. */
  onError?: (loaded: boolean) => void;
}

export interface HomeMap {
  /** New figures; `fit` moves back to everything the region choice shows. */
  update(points: readonly MapPoint[], fit: boolean): void;
  /** Fit the resorts of these regions and show them one by one; null goes back to everything. */
  showRegions(regions: readonly string[] | null): void;
  /** Mark one resort's marker (from the list: pointer hover or keyboard focus), or none. */
  highlight(resortId: string | null): void;
  /** The map's box was just shown or changed: measure it again. */
  resize(): void;
  destroy(): void;
}

/** From this zoom the markers are far enough apart to show one per resort. */
const RESORT_ZOOM = 5;

export function createHomeMap(container: HTMLElement, opts: HomeMapOptions): HomeMap {
  const map = new MapLibreMap({
    container,
    style: basemapStyleUrl(prefersDark()),
    center: [6.5, 45.4],
    zoom: 3,
    pitchWithRotate: false,
    dragRotate: false,
    renderWorldCopies: true,
    // One finger scrolls the page; two move the map.
    cooperativeGestures: true,
    attributionControl: { compact: true },
  });
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  // For checks in the development server only.
  if (import.meta.env.DEV) (container as HTMLElement & { atlasMap?: unknown }).atlasMap = map;

  let points = opts.points;
  let focused: readonly string[] | null = null;
  let focusZoom: number | null = null;
  let loaded = false;
  let lit: string | null = null;

  // The style names a fill pattern its sprite does not have ("wood-pattern"): give it an empty image, as the 3D map does.
  map.on('styleimagemissing', (e) => {
    const id = (e as { id?: string }).id;
    if (!id || map.hasImage(id)) return;
    map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  map.on('load', () => {
    loaded = true;
  });
  map.on('error', () => opts.onError?.(loaded));

  const markers = new Map<string, { marker: Marker; el: HTMLButtonElement }>();
  for (const p of points) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'map-marker';
    // The ranked list is the keyboard route; markers stay named and clickable for pointer and screen-reader users.
    el.tabIndex = -1;
    el.dataset.resortId = p.id;
    el.addEventListener('click', () => opts.onOpen(p.id));
    for (const ev of ['mouseenter', 'focus'] as const) el.addEventListener(ev, () => opts.onHover?.(p.id));
    for (const ev of ['mouseleave', 'blur'] as const) el.addEventListener(ev, () => opts.onHover?.(null));
    markers.set(p.id, { marker: new Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map), el });
  }
  const bubbles = new Map<string, { marker: Marker; el: HTMLButtonElement }>();

  function byResort(): boolean {
    return focused !== null || points.some((p) => !p.shown) || map.getZoom?.() >= RESORT_ZOOM;
  }

  /** Spread whatever is on screen so nothing is covered. Only what has its true place inside the map moves. */
  function layout(items: { marker: Marker; lon: number; lat: number; w: number; h: number }[]): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    for (const i of items) i.marker.setOffset?.([0, 0]);
    if (!map.project || width === 0) return;
    const inside = items.flatMap((i) => {
      const at = map.project([i.lon, i.lat]);
      return at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height ? [{ ...i, x: at.x, y: at.y }] : [];
    });
    // The zoom buttons (top right) and the attribution line (bottom).
    const reserved: Box[] = [
      { x: width - 30, y: 52, w: 56, h: 100 },
      // Open on a narrow map the credits take two lines.
      { x: width / 2, y: height - 28, w: width, h: 56 },
    ];
    placeBoxes(inside, width, height, reserved).forEach((offset, i) => inside[i]?.marker.setOffset(offset));
  }

  function paint(): void {
    const resorts = byResort();
    const max = Math.max(0, ...points.filter((p) => p.shown).map((p) => p.value ?? 0));
    const items: Parameters<typeof layout>[0] = [];
    for (const p of points) {
      const m = markers.get(p.id);
      if (!m) continue;
      const size = markerSize(p, max);
      const colours = markerColours(p);
      m.el.textContent = p.text;
      m.el.classList.toggle('is-nodata', p.value === null);
      m.el.classList.toggle('is-snow', p.metric === 'snow');
      m.el.style.background = colours?.fill ?? '';
      m.el.style.color = colours?.ink ?? '';
      m.el.style.width = m.el.style.height = `${size}px`;
      m.el.setAttribute('aria-label', p.label);
      // Hidden by the region choice, or folded into its region's bubble.
      m.el.style.display = p.shown && resorts ? '' : 'none';
      m.el.hidden = !(p.shown && resorts);
      // The region choice alone, for the list-sync rules.
      m.el.dataset.shown = String(p.shown);
      if (p.shown && resorts) items.push({ marker: m.marker, lon: p.lon, lat: p.lat, w: size, h: size });
    }
    const groups = resorts ? [] : regionBubbles(points);
    for (const [region, b] of bubbles) {
      if (!groups.some((g) => g.region === region)) {
        b.marker.remove();
        bubbles.delete(region);
      }
    }
    for (const g of groups) {
      let b = bubbles.get(g.region);
      if (!b) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'map-bubble';
        el.dataset.region = g.region;
        el.addEventListener('click', () => showRegions([g.region]));
        b = { el, marker: new Marker({ element: el }).setLngLat([g.lon, g.lat]).addTo(map) };
        bubbles.set(g.region, b);
      }
      const name = document.createElement('strong');
      name.textContent = g.name;
      const detail = document.createElement('span');
      detail.textContent = g.detail;
      const dot = document.createElement('span');
      dot.className = 'visually-hidden';
      dot.textContent = ' · ';
      b.el.replaceChildren(name, dot, detail);
      b.el.setAttribute('aria-label', g.label);
      items.push({ marker: b.marker, lon: g.lon, lat: g.lat, w: b.el.offsetWidth || 150, h: b.el.offsetHeight || 48 });
    }
    highlight(lit);
    layout(items);
  }

  function fit(regions: readonly string[] | null, instant: boolean): void {
    const b = boundsOf(points.filter((p) => p.shown && (!regions || regions.includes(p.region))));
    if (!b) return;
    const options = { padding: 40, maxZoom: 9 };
    if (instant || prefersReducedMotion()) map.fitBounds(b, { ...options, animate: false });
    else map.fitBounds(b, { ...options, duration: 900 });
  }

  function showRegions(regions: readonly string[] | null): void {
    focused = regions;
    focusZoom = null;
    fit(regions, false);
    paint();
  }

  function highlight(id: string | null): void {
    lit = id;
    const region = points.find((p) => p.id === id)?.region;
    for (const [rid, m] of markers) {
      const on = rid === id;
      m.el.classList.toggle('is-highlighted', on);
      m.el.style.zIndex = on ? '2' : '';
    }
    for (const [rid, b] of bubbles) b.el.classList.toggle('is-highlighted', rid === region);
  }

  map.on('moveend', () => {
    // Zooming well out of a chosen region brings the bubbles back.
    if (focused && map.getZoom) {
      if (focusZoom === null) focusZoom = map.getZoom();
      else if (map.getZoom() < focusZoom - 0.8) focused = null;
    }
    paint();
  });
  map.on('resize', () => paint());

  fit(null, true);
  paint();

  return {
    update(next, doFit) {
      points = next;
      if (doFit) {
        focused = null;
        fit(null, false);
      }
      paint();
    },
    showRegions,
    highlight,
    resize() {
      map.resize?.();
      if (!focused) fit(null, true);
      paint();
    },
    destroy() {
      for (const { marker } of [...markers.values(), ...bubbles.values()]) marker.remove();
      map.remove();
    },
  };
}
