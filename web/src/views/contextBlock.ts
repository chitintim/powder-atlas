import type { Day } from '../data/types';
import { localiseText } from '../lib/units';
import { h } from '../ui/dom';
import '../styles/context.css';

export const CONTEXT_TITLE = 'The weather behind it';
export const CONTEXT_STANDING = 'Background only. These lines do not change the score.';

/**
 * The selected day's regional context lines as plain sentences. A line with a source shows it after
 * the sentence, whatever its basis. With no lines the block is absent (null). `headingLevel` is 3 when the block sits
 * inside a section that has its own h2.
 */
export function renderContext(day: Day, headingLevel: 2 | 3 = 2): HTMLElement | null {
  const lines = day.context ?? [];
  if (lines.length === 0) return null;
  return h(
    'section',
    { class: 'context-block', 'aria-labelledby': 'context-heading' },
    h(`h${headingLevel}`, { id: 'context-heading', class: 'context-title' }, CONTEXT_TITLE),
    h(
      'ul',
      { class: 'context-lines' },
      lines.map((l) => h('li', null, localiseText(l.text), l.source ? [' ', h('small', { class: 'context-source' }, `Source: ${l.source}`)] : null)),
    ),
    h('p', { class: 'small context-standing' }, CONTEXT_STANDING),
  );
}
