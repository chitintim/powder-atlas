import { h } from './dom';

const NEW_ISSUE_URL = 'https://github.com/chitintim/powder-atlas/issues/new';

export interface FeedbackContext {
  resortName?: string;
  date?: string;
}

/** A prefilled report form on GitHub. Only what the page passes in goes into the link: nothing about the visitor. */
export function feedbackUrl(context: FeedbackContext = {}): string {
  const about = [context.resortName, context.date].filter(Boolean).join(', ');
  const body = [
    `Which resort and day: ${about}`,
    '',
    'What the page said:',
    '',
    'What it was really like:',
    '',
    'This report is public, so please leave out personal details.',
  ].join('\n');
  return `${NEW_ISSUE_URL}?${new URLSearchParams({ title: about ? `Was this right? ${about}` : 'Was this right?', body }).toString()}`;
}

/** "Was this right?", as a link that says it leaves the site. A GitHub account is needed to send the report. */
export function feedbackLink(context?: FeedbackContext): HTMLAnchorElement {
  return h(
    'a',
    { class: 'outside-link feedback-link', href: feedbackUrl(context), target: '_blank', rel: 'noopener noreferrer' },
    'Was this right? Tell us on GitHub (account needed, public)',
    h('span', { 'aria-hidden': 'true' }, '↗'),
    h('span', { class: 'visually-hidden' }, ' (another site, opens in a new tab)'),
  );
}
