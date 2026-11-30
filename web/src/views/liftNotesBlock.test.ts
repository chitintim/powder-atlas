import { describe, expect, it } from 'vitest';
import { DataValidationError, validateResortFile } from '../data/validate';
import type { Day } from '../data/types';
import { rawSample } from '../testing/sampleFixtures';
import { LIFT_NOTES_STANDING, LIFT_NOTES_TITLE, renderLiftNotes } from './liftNotesBlock';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const withNotes = (notes: unknown): any => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = rawSample('resorts/kiroro.json') as any;
  r.days[0].lift_notes = notes;
  return r;
};
const dayWith = (notes?: string[]): Day => ({ lift_notes: notes }) as Day;

describe('lift_notes validation', () => {
  it('accepts 0 to 3 non-empty strings and absence', () => {
    for (const n of [[], ['a'], ['a', 'b', 'c']]) {
      expect(validateResortFile(withNotes(n)).days[0]?.lift_notes).toEqual(n);
    }
    expect(validateResortFile(withNotes(undefined)).days[0]?.lift_notes).toBeUndefined();
  });
  it('rejects 4 items, an empty string and a non-array with a path', () => {
    for (const bad of [['a', 'b', 'c', 'd'], ['a', ''], 'text', { a: 1 }, ['a', 3]]) {
      expect(() => validateResortFile(withNotes(bad))).toThrow(DataValidationError);
      expect(() => validateResortFile(withNotes(bad))).toThrow(/days\[0\]\.lift_notes/);
    }
  });
});

describe('lift notes block', () => {
  it('renders 1 and 3 notes with the standing line', () => {
    for (const n of [1, 3]) {
      const el = renderLiftNotes(dayWith(['x', 'y', 'z'].slice(0, n)));
      expect(el?.querySelectorAll('li').length).toBe(n);
      expect(el?.querySelector('h2')?.textContent).toBe(LIFT_NOTES_TITLE);
      expect(el?.textContent).toContain(LIFT_NOTES_STANDING);
    }
  });
  it('is absent for none or missing', () => {
    expect(renderLiftNotes(dayWith([]))).toBeNull();
    expect(renderLiftNotes(dayWith(undefined))).toBeNull();
  });
  it('standing line is verbatim', () => {
    expect(LIFT_NOTES_STANDING).toBe(
      "Rules of thumb from the weather model. They do not know whether a lift or piste is open, closed or on hold. Check the resort's own lift status.",
    );
  });
  it('wording avoids safe, risk, danger, guarantee', () => {
    expect(`${LIFT_NOTES_TITLE} ${LIFT_NOTES_STANDING}`).not.toMatch(/safe|risk|danger|guarantee/i);
  });
});
