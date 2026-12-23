/**
 * The home map: MapLibre plus one marker per resort. Loaded lazily (dynamic import),
 * so the list and resort pages never wait for it.
 */
import { Marker } from 'maplibre-gl';
import type { IndexFile, IndexResort } from '../data/types';
import { CLASS_LABELS } from '../lib/classes';
import { outlookAt } from '../lib/days';
import { boundsOf } from '../lib/regions';
import { scoreStep } from '../lib/scoreScale';
import { isStillForecast, newSnowText } from '../lib/snowLabel';
import { createMap } from './createMap';

export interface HomeMapOptions {
  index: IndexFile;
  /** Day offset from each resort's own local today. */
  offset: number;
  onOpen: (resortId: string) => void;
  visible: (r: IndexResort) => boolean;
  /** The pointer or focus moved onto a marker (id) or off it (null). The list uses this to mark its item. */
  onHover?: (resortId: string | null) => void;
}

export interface HomeMap {
  setOffset(offset: number): void;
  setVisible(visible: (r: IndexResort) => boolean, fit: boolean): void;
  /** Mark one resort's marker (from the list: pointer hover or keyboard focus), or none. */
  highlight(resortId: string | null): void;
  destroy(): void;
}

export function markerLabel(r: IndexResort, offset: number): string {
  const o = outlookAt(r.outlook, offset);
  if (!o) return `${r.name}: no data for this day`;
  // The same new-snow words as the list row beside the map.
  const snow = newSnowText(o.new_snow_24h_cm, { forecast: isStillForecast(o.date, r.timezone, new Date()) }).replace(/^N/, 'n');
  return `${r.name}: ${o.best_score}, ${CLASS_LABELS[o.class].toLowerCase()}, ${snow}`;
}

export function createHomeMap(container: HTMLElement, opts: HomeMapOptions): HomeMap {
  const atlas = createMap(container);
  let offset = opts.offset;
  let visible = opts.visible;
  const markers = new Map<string, { marker: Marker; el: HTMLButtonElement; resort: IndexResort }>();

  for (const r of opts.index.resorts) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'map-marker';
    // The ranked list is the keyboard route; markers stay named and clickable for pointer and screen-reader users.
    el.tabIndex = -1;
    el.dataset.resortId = r.id;
    el.addEventListener('click', () => opts.onOpen(r.id));
    for (const ev of ['mouseenter', 'focus'] as const) el.addEventListener(ev, () => opts.onHover?.(r.id));
    for (const ev of ['mouseleave', 'blur'] as const) el.addEventListener(ev, () => opts.onHover?.(null));
    const marker = new Marker({ element: el }).setLngLat([r.lon, r.lat]).addTo(atlas.map);
    markers.set(r.id, { marker, el, resort: r });
  }

  function paint(): void {
    for (const { el, resort } of markers.values()) {
      const o = outlookAt(resort.outlook, offset);
      el.classList.toggle('is-nodata', o === null);
      if (o) {
        const step = scoreStep(o.best_score);
        el.textContent = String(o.best_score);
        el.style.background = step.fill;
        el.style.color = step.ink;
      } else {
        el.textContent = '–';
        el.style.background = '';
        el.style.color = '';
      }
      el.setAttribute('aria-label', markerLabel(resort, offset));
      el.hidden = !visible(resort);
      el.style.display = visible(resort) ? '' : 'none';
    }
  }

  /** Fit to the coordinates of the resorts that are shown (the selected region, or all). */
  function fit(instant: boolean): void {
    const pts = opts.index.resorts.filter(visible);
    const b = boundsOf(pts);
    if (b) atlas.fitBounds(b, instant);
  }

  paint();
  fit(true);

  return {
    setOffset(o) {
      offset = o;
      paint();
    },
    setVisible(v, doFit) {
      visible = v;
      paint();
      if (doFit) fit(false);
    },
    highlight(id) {
      for (const [rid, m] of markers) {
        const on = rid === id;
        m.el.classList.toggle('is-highlighted', on);
        m.el.style.zIndex = on ? '2' : '';
      }
    },
    destroy() {
      for (const { marker } of markers.values()) marker.remove();
      atlas.destroy();
    },
  };
}
