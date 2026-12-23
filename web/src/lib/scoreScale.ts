/**
 * The one score colour scale. Five steps, sequential in lightness (light = poor,
 * dark = exceptional), so it survives colour-vision differences and greyscale.
 * The score number is always printed next to the colour. The blues mean "snow score" and nothing else: the
 * site's accent is a different hue (tokens.css).
 */
export interface ScoreStep {
  readonly id: 'poor' | 'fair' | 'good' | 'very-good' | 'exceptional';
  readonly label: string;
  readonly min: number;
  readonly max: number;
  /** Fill colour. */
  readonly fill: string;
  /** Text colour used on the fill (contrast of at least 4.5:1, see tests). */
  readonly ink: string;
}

export const SCORE_STEPS: readonly ScoreStep[] = [
  { id: 'poor', label: 'poor', min: 0, max: 19, fill: '#e9eef4', ink: '#142033' },
  { id: 'fair', label: 'fair', min: 20, max: 39, fill: '#b7d2e6', ink: '#142033' },
  { id: 'good', label: 'good', min: 40, max: 59, fill: '#6da7d2', ink: '#0b1626' },
  { id: 'very-good', label: 'very good', min: 60, max: 79, fill: '#2f6fae', ink: '#ffffff' },
  { id: 'exceptional', label: 'exceptional', min: 80, max: 100, fill: '#103a6b', ink: '#ffffff' },
];

export function scoreStep(score: number): ScoreStep {
  const s = Math.min(100, Math.max(0, Math.round(Number.isFinite(score) ? score : 0)));
  return SCORE_STEPS.find((st) => s >= st.min && s <= st.max) ?? (SCORE_STEPS[0] as ScoreStep);
}

export const scoreLabel = (score: number): string => scoreStep(score).label;

/**
 * A score tile keeps a boundary of at least 3:1 against the card it sits on (WCAG 1.4.11). Where its own fill
 * does not reach that (the pale steps on a light card, the darkest step on a dark card) it needs a 1 px edge in
 * the control-border colour; components.css draws it and tokens.test.ts checks both lists agree.
 */
export function tileNeedsEdge(step: ScoreStep, surface: string): boolean {
  return contrastRatio(step.fill, surface) < 3;
}

/** "0-19" style range text for the legend. */
export function stepRange(step: ScoreStep): string {
  return `${step.min}–${step.max}`;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`bad colour ${hex}`);
  const n = parseInt(m[1] as string, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
