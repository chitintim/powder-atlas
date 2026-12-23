import { describe, expect, it } from 'vitest';
import { GLOSSARY, glossaryEntry, isTermId } from './glossary';

describe('glossary', () => {
  it('has the seed entries, each with a label and a text', () => {
    for (const id of ['band', 'facing', 'freezing-level']) expect(Object.keys(GLOSSARY)).toContain(id);
    for (const e of Object.values(GLOSSARY)) {
      expect(e.label.length).toBeGreaterThan(0);
      expect(e.text.length).toBeGreaterThan(20);
    }
  });
  it('looks terms up and says no for unknown ones', () => {
    expect(glossaryEntry('band')?.label).toBe('Mountain height');
    expect(glossaryEntry('nope')).toBeNull();
    expect(isTermId('toString')).toBe(false);
  });
});

describe('glossary: the full list', () => {
  const needed = ['score', 'score-poor', 'score-fair', 'score-good', 'score-very-good', 'score-exceptional', 'new-snow', 'modelled-powder', 'ground-snow', 'band', 'facing', 'how-sure', 'score-parts', 'part-depth', 'part-density', 'part-wind', 'part-surface', 'part-layering', 'part-underneath', 'powder-day', 'forecast-runs', 'rain-line', 'freezing-level', 'wind-hold', 'crust', 'base-depth', 'estimate'];
  it('has an entry for every term a skier meets', () => {
    for (const id of needed) expect(isTermId(id), id).toBe(true);
  });
  it('keeps every entry short and in plain words', () => {
    for (const [id, e] of Object.entries(GLOSSARY)) {
      expect(e.label.length, id).toBeGreaterThan(0);
      expect(e.text.length, id).toBeLessThan(300);
      expect(e.text, id).not.toMatch(/\bensemble\b|\bband\b|\baspect\b/i);
    }
  });
});
