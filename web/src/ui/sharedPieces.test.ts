/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderErrorView } from '../app';
import { SCORE_STEPS, tileNeedsEdge } from '../lib/scoreScale';
import { createLazyView } from '../views/lazyView';
import type { View } from '../views/types';
import { h } from './dom';
import { feedbackLink, feedbackUrl } from './feedbackLink';
import { scoreLegendLine, scoreTile } from './scoreChip';

const sheet = (name: string): string => readFileSync(`${process.cwd()}/src/styles/${name}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const components = sheet('components.css');

afterEach(() => {
  document.body.replaceChildren();
});

describe('score tile', () => {
  it('prints number and word and is read as one thing', () => {
    const el = scoreTile(91, { word: true });
    expect(el.querySelector('.score-chip')?.textContent).toBe('91');
    expect(el.querySelector('.score-word')?.textContent).toBe('Exceptional');
    expect(el.getAttribute('aria-label')).toBe('Powder score 91 of 100, exceptional');
    expect(el.querySelector('.score-chip')?.getAttribute('aria-hidden')).toBe('true');
  });
  it('handles no data, sizes, a label and a dry day', () => {
    expect(scoreTile(null).getAttribute('aria-label')).toBe('Powder score: no data');
    expect(scoreTile(null).querySelector('.score-word')).toBeNull();
    expect(scoreTile(50, { size: 'sm' }).querySelector('.score-chip-lg')).toBeNull();
    expect(scoreTile(50, { size: 'lg' }).querySelector('.score-chip-xl')).not.toBeNull();
    expect(scoreTile(50, { label: 'Best score' }).getAttribute('aria-label')).toBe('Best score 50 of 100, good');
    const dry = scoreTile(30, { word: true, wordText: 'No fresh snow' });
    expect(dry.textContent).toBe('30No fresh snow');
    expect(dry.getAttribute('aria-label')).toBe('Powder score 30 of 100, no fresh snow');
  });
  it('has its one-line legend', () => {
    expect(scoreLegendLine().textContent).toBe('Powder score, 0 to 100. Darker is better.');
  });
  it('draws an edge on exactly the steps that need one in each theme', () => {
    const colour = (css: string, step: string) => new RegExp(`\\[data-step='${step}'\\][^{}]*\\{ border-color: ([^;]+);`, 'g').exec(css)?.[1];
    const darkAt = components.indexOf('@media (prefers-color-scheme: dark)');
    const light = components.slice(0, darkAt);
    const dark = components.slice(darkAt, components.indexOf('.score-tile {'));
    for (const st of SCORE_STEPS) {
      const inLight = colour(light, st.id) === 'var(--color-control-border)';
      const override = colour(dark, st.id);
      const inDark = override ? override === 'var(--color-control-border)' : inLight;
      expect(inLight, `light ${st.id}`).toBe(tileNeedsEdge(st, '#ffffff'));
      expect(inDark, `dark ${st.id}`).toBe(tileNeedsEdge(st, '#111a29'));
    }
  });
});

describe('shared styles', () => {
  it('keeps hidden text inside a table scroller and the chip strips', () => {
    expect(components).toMatch(/\.table-wrap \{ position: relative; overflow-x: auto;/);
    expect(components).toMatch(/\.segmented, \.day-strip \{[^}]*position: relative; overflow-x: auto;/);
  });
  it('fills only the chosen day; other chosen controls are tinted with an accent edge', () => {
    expect(components).toMatch(/\.day-btn\[aria-checked='true'\] \{ background: var\(--color-accent\);/);
    const tint = /\.chip-btn\[aria-checked='true'\][^{}]*\{([^}]*)\}/.exec(components);
    expect(tint?.[0]).toContain(".seg-btn[aria-checked='true']");
    expect(tint?.[1]).toContain('color-mix(in srgb, var(--color-accent) 12%, var(--color-surface))');
    expect(tint?.[1]).toContain('border-color: var(--color-accent)');
  });
  it('uppercases only table column heads', () => {
    for (const rule of components.matchAll(/([^{}]+)\{[^{}]*text-transform: uppercase[^{}]*\}/g)) expect((rule[1] as string).trim()).toBe('.data-table thead th');
    expect(sheet('base.css')).not.toContain('uppercase');
  });
});

describe('could not load', () => {
  const spec = (reload: () => void) => ({ className: 'x', title: 'Page', loadingText: 'Loading…', errorText: 'This page could not load.', reload });
  const page = (): View => ({ el: h('div', null, h('h1', { id: 'page-heading', tabindex: '-1' }, 'Page'), 'loaded'), title: 'Page' });

  it('tries the load again and leaves focus on the heading of the page that arrives', async () => {
    let calls = 0;
    const view = createLazyView(spec(vi.fn()), () => (++calls === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(page)));
    document.body.append(view.el);
    await view.ready;
    const button = view.el.querySelector<HTMLButtonElement>('button.load-retry') as HTMLButtonElement;
    expect(button.textContent).toBe('Try again');
    button.focus();
    button.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.body.textContent).toContain('loaded');
    expect(document.activeElement?.id).toBe('page-heading');
  });
  it('reloads the page when trying again has failed too', async () => {
    const reload = vi.fn();
    const view = createLazyView(spec(reload), () => Promise.reject(new Error('offline')));
    document.body.append(view.el);
    await view.ready;
    const press = () => {
      const b = view.el.querySelector<HTMLButtonElement>('button.load-retry') as HTMLButtonElement;
      b.focus();
      b.click();
    };
    press();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement?.className).toContain('load-retry');
    press();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it('the error page has the button too', () => {
    const retry = vi.fn();
    renderErrorView('No data could be loaded.', retry).el.querySelector<HTMLButtonElement>('button.load-retry')?.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('Was this right?', () => {
  it('is an outside link with a prefilled report and nothing about the visitor', () => {
    const a = feedbackLink({ resortName: 'Niseko United', date: '2026-12-23' });
    expect(a.target).toBe('_blank');
    expect(a.rel).toBe('noopener noreferrer');
    expect(a.textContent).toContain('another site');
    const url = new URL(a.href);
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/chitintim/powder-atlas/issues/new');
    expect([...url.searchParams.keys()]).toEqual(['title', 'body']);
    expect(url.searchParams.get('title')).toBe('Was this right? Niseko United, 2026-12-23');
    for (const q of ['Which resort and day:', 'What the page said:', 'What it was really like:']) expect(url.searchParams.get('body')).toContain(q);
    expect(new URL(feedbackUrl()).searchParams.get('title')).toBe('Was this right?');
  });
});
