import { isFavourite, subscribe, toggleFavourite } from '../lib/prefs';
import { h } from './dom';

/**
 * The star that adds or removes a resort from "My resorts" (kept in this browser, see lib/prefs).
 * It repaints when the choice changes anywhere on the page and stops listening once it has left the page.
 * Stub: the star glyph and the styling (classes `fav-*`) are the owner's.
 */
export function createFavButton(id: string, name: string): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: 'fav-btn', 'data-resort-id': id });
  function paint(): void {
    const on = isFavourite(id);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? `Remove ${name} from my resorts` : `Add ${name} to my resorts`);
    btn.textContent = on ? '★' : '☆';
  }
  btn.addEventListener('click', () => {
    toggleFavourite(id);
  });
  let seen = false;
  const off = subscribe(() => {
    if (btn.isConnected) seen = true;
    else if (seen) return off();
    paint();
  });
  paint();
  return btn;
}
