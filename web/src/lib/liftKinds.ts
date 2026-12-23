/** Lift types from OpenStreetMap, grouped as a skier would see them. Nothing here says whether a lift is running. */
export type LiftKind = 'cable' | 'chair' | 'drag' | 'other';

const KINDS: Record<string, { kind: LiftKind; name: string }> = {
  gondola: { kind: 'cable', name: 'Gondola' },
  cable_car: { kind: 'cable', name: 'Cable car' },
  mixed_lift: { kind: 'cable', name: 'Gondola and chairlift' },
  funicular: { kind: 'cable', name: 'Funicular' },
  chair_lift: { kind: 'chair', name: 'Chairlift' },
  drag_lift: { kind: 'drag', name: 'Drag lift' },
  't-bar': { kind: 'drag', name: 'T-bar' },
  'j-bar': { kind: 'drag', name: 'J-bar' },
  platter: { kind: 'drag', name: 'Button lift' },
  rope_tow: { kind: 'drag', name: 'Rope tow' },
  magic_carpet: { kind: 'drag', name: 'Magic carpet' },
};

export const liftKind = (aerialway: string | null | undefined): LiftKind => KINDS[aerialway ?? '']?.kind ?? 'other';
export const liftTypeName = (aerialway: string | null | undefined): string => KINDS[aerialway ?? '']?.name ?? 'Lift';

/** "Chairlift: Ace Quad" or "Chairlift (no name in the map data)". */
export function liftText(name: string, aerialway: string): string {
  return name.trim() ? `${liftTypeName(aerialway)}: ${name.trim()}` : `${liftTypeName(aerialway)} (no name in the map data)`;
}

export const LIFT_LEGEND: readonly { kind: LiftKind; text: string }[] = [
  { kind: 'cable', text: 'Gondola or cable car' },
  { kind: 'chair', text: 'Chairlift' },
  { kind: 'drag', text: 'Drag lift' },
];
