import { afterEach, describe, expect, it } from 'vitest';
import { GLOSSARY } from '../lib/glossary';
import { setPrefs } from '../lib/prefs';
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

describe('helpTerm: amounts follow the units setting', () => {
  afterEach(() => setPrefs({ units: { snow: 'cm', temp: 'c', wind: 'kmh', length: 'm' } }));
  const shown = (el: HTMLElement) => el.querySelector('.help-pop')!.textContent!;

  it('shows the Next snow help in inches, and repaints when the units change', () => {
    setPrefs({ units: { snow: 'in' } });
    const el = helpTerm('next-snow');
    document.body.append(el);
    expect(shown(el)).toContain('have 2 in or more of new snow');
    el.querySelector('button')!.click();
    setPrefs({ units: { snow: 'cm' } });
    expect(shown(el)).toContain('5 cm or more');
    setPrefs({ units: { snow: 'in' } });
    expect(shown(el)).toContain('2 in or more');
    el.querySelector('button')!.click();
    el.remove();
  });

  it('uses the units chosen after the term was built, once it is opened', () => {
    const el = helpTerm('powder-day');
    document.body.append(el);
    setPrefs({ units: { snow: 'in', temp: 'f' } });
    el.querySelector('button')!.click();
    expect(shown(el)).toContain('6 in or more');
    el.querySelector('button')!.click();
    el.remove();
  });

  it('leaves no metric amount in any entry with inches, feet and Fahrenheit', () => {
    setPrefs({ units: { snow: 'in', temp: 'f', wind: 'mph', length: 'ft' } });
    for (const id of Object.keys(GLOSSARY)) expect(shown(helpTerm(id)), id).not.toMatch(/\d[ \u00a0]?(?:cm|mm|km\/h|°C|m\b)|\d degrees/);
    expect(shown(helpTerm('freezing-level'))).toContain('32 °F');
  });
});
