/**
 * Plain-language meanings of the words the site uses, shown by `ui/help.ts` (tap or keyboard, never hover only).
 * Seed entries only: the owner of help text adds the rest. Keep the avalanche words out (see wording.test.ts).
 */
export interface GlossaryEntry {
  /** The word as shown on the page. */
  label: string;
  /** One or two short sentences a skier would say. */
  text: string;
}

export const GLOSSARY = {
  band: {
    label: 'Mountain height',
    text: 'We score three heights on every mountain: lower, mid and upper. Higher is colder and usually has better snow.',
  },
  facing: {
    label: 'Facing',
    text: 'Which way a slope points. North-facing slopes stay in the shade and keep snow soft for longer. South-facing slopes get the sun.',
  },
  'freezing-level': {
    label: 'Freezing level',
    text: 'The height where the air is exactly 0 degrees. Above it, precipitation falls as snow. Below it, as rain.',
  },
} as const satisfies Record<string, GlossaryEntry>;

export type TermId = keyof typeof GLOSSARY;

export function isTermId(id: string): id is TermId {
  return Object.prototype.hasOwnProperty.call(GLOSSARY, id);
}

/** The entry for a term id, or null when there is none. */
export function glossaryEntry(id: string): GlossaryEntry | null {
  return isTermId(id) ? GLOSSARY[id] : null;
}
