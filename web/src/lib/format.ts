/** Format a snow depth in centimetres, e.g. 12.4 -> "12 cm"; trace amounts -> "<1 cm". */
export function formatCm(value: number): string {
  if (!Number.isFinite(value)) return '–';
  if (value <= 0) return '0 cm';
  if (value < 1) return '<1 cm';
  return `${Math.round(value)} cm`;
}
