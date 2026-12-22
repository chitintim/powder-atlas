import { isFavourite, subscribe, toggleFavourite } from '../lib/prefs';
import '../styles/search.css';
import { h } from './dom';

/**
 * The star that adds or removes a resort from "My resorts" (kept in this browser, see lib/prefs).
 * A 44 px button whose name never changes: `aria-pressed` alone says whether the resort is starred. It repaints when
 * the choice changes anywhere on the page and stops listening once it has left the page.
 */
export function createFavButton(id: string, name: string): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: 'fav-btn', 'data-resort-id': id });
  const star = h('span', { class: 'fav-star', 'aria-hidden': 'true' });
  btn.append(star);
  function paint(): void {
    const on = isFavourite(id);
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('is-on', on);
    star.textContent = on ? '★' : '☆';
  }
  btn.addEventListener('click', (ev) => {
    // A star inside a card must never open the card's link.
    ev.stopPropagation();
    toggleFavourite(id);
  });
  btn.setAttribute('aria-label', `Keep ${name} in My resorts`);
  // A star that is no longer on the page stops listening at the next change, so repainted lists do not pile up.
  const off = subscribe(() => {
    if (!btn.isConnected) return off();
    paint();
  });
  paint();
  return btn;
}
