import '../styles/more.css';
import { createPrefsControl } from '../ui/prefsControl';
import { h } from '../ui/dom';
import { feedbackLink } from '../ui/feedbackLink';
import { MORE_TITLE } from './titles';
import type { ShellContext, View } from './types';

export interface MoreLink {
  title: string;
  note: string;
  href: string;
}

/**
 * The places behind the fourth tab, in reading order. "Is it any good?" opens the geeky page at that section
 * (`?s=good`; a bare #fragment would be read by the router as an in-page anchor on the current view).
 * The avalanche link avoids the avalanche-forecast words on purpose (wording rule); the full text is on About.
 */
export const MORE_LINKS: readonly MoreLink[] = [
  { title: 'The geeky stuff', note: 'How the score is worked out, in plain words, with the numbers behind it.', href: '#/model' },
  { title: 'Is it any good?', note: 'What the score does well and what it cannot tell you.', href: '#/model?s=good' },
  { title: 'Avalanche information', note: 'The standing notice, and how bulletins are shown. Each resort page has the link for its area.', href: '#/about?s=avalanche' },
  { title: 'Where the data comes from', note: 'The free weather and map sources, and how to read the code.', href: '#/about?s=data' },
  { title: 'About powder-atlas', note: 'What this site is for and where its code lives.', href: '#/about' },
];

/** `#/more`: the geeky stuff, About, avalanche information, sources and the settings. Works without a forecast. */
export function createMoreView(ctx: ShellContext): View {
  let stop: (() => void) | undefined;
  const prefs = createPrefsControl((off) => (stop = off));
  const el = h(
    'div',
    { class: 'more', 'data-has-data': String(ctx.store !== null) },
    h('div', { class: 'page-head' }, h('h1', { id: 'page-heading', tabindex: '-1' }, MORE_TITLE), h('p', { class: 'lede' }, 'About the site, and your settings.')),
    h(
      'ul',
      { class: 'more-list' },
      MORE_LINKS.map((l) => h('li', null, h('a', { class: 'more-link', href: l.href }, h('span', { class: 'more-title' }, l.title), h('span', { class: 'more-note' }, l.note)))),
    ),
    h('section', { class: 'section more-feedback', 'aria-labelledby': 'more-feedback-heading' }, h('h2', { id: 'more-feedback-heading' }, 'Was the forecast right?'), h('p', null, feedbackLink()), h('p', { class: 'muted' }, 'Say what the page said and what you found on the snow. You need a GitHub account.')),
    h('section', { class: 'section more-settings', 'aria-labelledby': 'more-settings-heading' }, h('h2', { id: 'more-settings-heading' }, 'Settings'), prefs),
  );
  return { el, title: MORE_TITLE, destroy: () => stop?.() };
}
