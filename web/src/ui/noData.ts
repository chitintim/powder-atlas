import { h } from './dom';

export const NO_DATA_LABEL = 'no data';

/** An en dash that a screen reader announces as "no data". */
export function noData(): HTMLElement {
  return h('span', { class: 'no-data', role: 'img', 'aria-label': NO_DATA_LABEL }, '–');
}

/** Text as it is, or the "no data" dash when the formatter returned the dash for a missing value. */
export function valueOrNoData(text: string): Node | string {
  return text === '–' ? noData() : text;
}
