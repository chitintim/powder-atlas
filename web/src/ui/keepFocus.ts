const KEYS = ['data-resort-id', 'data-pick', 'data-value', 'data-day'];

/**
 * Runs a repaint that may replace the control the visitor is on, without letting keyboard focus fall to the page body:
 * the matching new control (same tag, class and data attributes) takes it, else `fallback()`.
 */
export function keepFocus(root: HTMLElement, repaint: () => void, fallback: () => HTMLElement | null): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === root || !root.contains(el)) return repaint();
  const attrs = KEYS.filter((k) => el.hasAttribute(k)).map((k) => `[${k}="${el.getAttribute(k)}"]`);
  const selector = attrs.length > 0 ? `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''}${attrs.join('')}` : null;
  repaint();
  if (el.isConnected && !el.closest('[hidden]')) return;
  const next = (selector ? root.querySelector<HTMLElement>(selector) : null) ?? fallback();
  if (!next) return;
  if (!next.matches('a[href], button, input, select, textarea, [tabindex]')) next.setAttribute('tabindex', '-1');
  next.focus({ preventScroll: true });
}
