import { describe, expect, it } from 'vitest';
import { GLOSSARY, glossaryEntry, isTermId } from './glossary';

describe('glossary', () => {
  it('has the seed entries, each with a label and a text', () => {
    expect(Object.keys(GLOSSARY).sort()).toEqual(['band', 'facing', 'freezing-level']);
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
