/**
 * The home map: MapLibre plus one marker per resort. Loaded lazily (dynamic import),
 * so the list and resort pages never wait for it.
 */
import { Marker } from 'maplibre-gl';
import type { IndexFile, IndexResort } from '../data/types';
import { CLASS_LABELS } from '../lib/classes';
import { boundsOf } from '../lib/regions';
import { scoreStep } from '../lib/scoreScale';
import { createMap } from './createMap';

export interface HomeMapOptions {
  index: IndexFile;
  date: string;
  onOpen: (resortId: string) => void;
  visible: (r: IndexResort) => boolean;
}

export interface HomeMap {
  setDate(date: string): void;
  setVisible(visible: (r: IndexResort) => boolean, fit: boolean): void;
  destroy(): void;
}

export function markerLabel(r: IndexResort, date: string): string {
  const o = r.outlook.find((x) => x.date === date);
  if (!o) return r.name;
  const snow = o.new_snow_24h_cm === null ? 'new snow unknown' : `${Math.round(o.new_snow_24h_cm)} cm new snow`;
  return `${r.name}: ${o.best_score}, ${CLASS_LABELS[o.class].toLowerCase()}, ${snow}`;
}

export function createHomeMap(container: HTMLElement, opts: HomeMapOptions): HomeMap {
  const atlas = createMap(container);
  let date = opts.date;
  let visible = opts.visible;
  const markers = new Map<string, { marker: Marker; el: HTMLButtonElement; resort: IndexResort }>();

  for (const r of opts.index.resorts) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'map-marker';
    // The ranked list is the keyboard route; markers stay named and clickable for pointer and screen-reader users.
    el.tabIndex = -1;
    el.addEventListener('click', () => opts.onOpen(r.id));
    const marker = new Marker({ element: el }).setLngLat([r.lon, r.lat]).addTo(atlas.map);
    markers.set(r.id, { marker, el, resort: r });
  }

  function paint(): void {
    for (const { el, resort } of markers.values()) {
      const o = resort.outlook.find((x) => x.date === date);
      const score = o?.best_score ?? 0;
      const step = scoreStep(score);
      el.textContent = String(score);
      el.style.background = step.fill;
      el.style.color = step.ink;
      el.setAttribute('aria-label', markerLabel(resort, date));
      el.hidden = !visible(resort);
      el.style.display = visible(resort) ? '' : 'none';
    }
  }

  function fit(): void {
    const pts = opts.index.resorts.filter(visible);
    const b = boundsOf(pts);
    if (b) atlas.fitBounds(b);
  }

  paint();
  fit();

  return {
    setDate(d) {
      date = d;
      paint();
    },
    setVisible(v, doFit) {
      visible = v;
      paint();
      if (doFit) fit();
    },
    destroy() {
      for (const { marker } of markers.values()) marker.remove();
      atlas.destroy();
    },
  };
}
