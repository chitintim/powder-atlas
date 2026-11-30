const LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type AspectLabel = (typeof LABELS)[number];

/** Map a compass bearing in degrees (any real number) to one of 8 aspect labels. */
export function aspectLabel(deg: number): AspectLabel {
  const normalised = ((deg % 360) + 360) % 360;
  return LABELS[Math.round(normalised / 45) % 8] as AspectLabel;
}
