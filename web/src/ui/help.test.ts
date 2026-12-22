import { describe, expect, it } from 'vitest';
import { helpTerm } from './help';

describe('helpTerm', () => {
  it('opens and closes its explanation with the button and Escape', () => {
    const el = helpTerm('band', 'band');
    document.body.append(el);
    const btn = el.querySelector('button') as HTMLButtonElement;
    const pop = el.querySelector('.help-pop') as HTMLElement;
    expect(btn.textContent).toBe('band');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(pop.hidden).toBe(true);
    expect(btn.getAttribute('aria-controls')).toBe(pop.id);
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(pop.hidden).toBe(false);
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(pop.hidden).toBe(true);
    expect(helpTerm('band').textContent).toContain('Mountain height');
  });
  it('shows an unknown term as plain text', () => {
    const el = helpTerm('nope', 'thing');
    expect(el.querySelector('button')).toBeNull();
    expect(el.textContent).toBe('thing');
  });
});

describe('helpTerm: touch and keyboard behaviour', () => {
  it('closes on a tap elsewhere and keeps focus on the button after Escape', () => {
    const el = helpTerm('crust');
    document.body.append(el);
    const btn = el.querySelector('button') as HTMLButtonElement;
    const pop = el.querySelector('.help-pop') as HTMLElement;
    btn.click();
    expect(pop.hidden).toBe(false);
    document.body.click();
    expect(pop.hidden).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    btn.focus();
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(pop.hidden).toBe(true);
    expect(document.activeElement).toBe(btn);
    el.remove();
  });
  it('is a real button of type button, with the panel named by aria-controls', () => {
    const el = helpTerm('how-sure', 'how sure');
    const btn = el.querySelector('button')!;
    expect(btn.type).toBe('button');
    expect(el.querySelector(`#${btn.getAttribute('aria-controls')}`)?.textContent).toContain('not a percentage');
  });
});
