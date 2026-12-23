import { h } from './dom';

export const NO_DATA_LABEL = 'no data';

/** An en dash that a screen reader announces as "no data". */
export function noData(): HTMLElement {
  return h('span', { class: 'no-data', role: 'img', 'aria-label': NO_DATA_LABEL }, '–');
}

export const RETRY_LABEL = 'Try again';

/**
 * A "could not load" message with a "Try again" button. `retry` starts the load again; before calling it, move focus
 * to something that stays on the page (the section or page heading), because the button is usually removed.
 */
export function loadFailed(message: string, retry: () => void): HTMLElement {
  return h(
    'div',
    { class: 'load-failed' },
    h('p', { class: 'error', role: 'alert' }, message),
    h('button', { type: 'button', class: 'btn btn-quiet load-retry', onClick: retry }, RETRY_LABEL),
  );
}

/** Text as it is, or the "no data" dash when the formatter returned the dash for a missing value. */
export function valueOrNoData(text: string): Node | string {
  return text === '–' ? noData() : text;
}
