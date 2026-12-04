/**
 * Automatic Page & Nested Modal Scroll Controller.
 * Detects active modals before falling back to main page containers,
 * scrolls to hidden lower fields cleanly, and preserves all form state.
 */

export type ScrollDirection = 'down' | 'up' | 'top' | 'bottom';

export function getActiveScrollContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  // Priority 1: Nested modal body if a dialog is open
  const modalBody = document.querySelector<HTMLElement>('[data-voice-modal-body="true"]');
  if (modalBody && modalBody.scrollHeight > modalBody.clientHeight) {
    return modalBody;
  }
  // Priority 2: Main content scroll area
  const mainEl = document.querySelector<HTMLElement>('[data-voice-main="true"], main');
  if (mainEl && mainEl.scrollHeight > mainEl.clientHeight) {
    return mainEl;
  }
  return document.documentElement;
}

export function performVoiceScroll(direction: ScrollDirection): { scrolled: boolean; target: string } {
  const container = getActiveScrollContainer();
  if (!container) return { scrolled: false, target: 'none' };

  const targetLabel = container.hasAttribute('data-voice-modal-body') ? 'modal' : 'page';
  const step = Math.max(220, Math.round(container.clientHeight * 0.65));

  try {
    if (direction === 'down') {
      container.scrollBy({ top: step, behavior: 'smooth' });
    } else if (direction === 'up') {
      container.scrollBy({ top: -step, behavior: 'smooth' });
    } else if (direction === 'top') {
      container.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (direction === 'bottom') {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    }
    return { scrolled: true, target: targetLabel };
  } catch {
    return { scrolled: false, target: targetLabel };
  }
}

export function scrollToNamedField(fieldHint: string): boolean {
  if (typeof document === 'undefined' || !fieldHint) return false;
  const scope: ParentNode =
    document.querySelector('[data-voice-modal-body="true"]') ||
    document.querySelector('[data-voice-main="true"]') ||
    document;

  const lower = fieldHint.toLowerCase();
  const candidates = Array.from(scope.querySelectorAll<HTMLElement>('input, select, textarea, button'));

  for (const el of candidates) {
    const labelAttr = (el.getAttribute('data-voice-field') || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || '').toLowerCase();
    const wrapperLabel = (el.closest('div')?.querySelector('label')?.textContent || '').toLowerCase();
    if (labelAttr.includes(lower) || wrapperLabel.includes(lower)) {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
        el.focus({ preventScroll: true });
      }
      return true;
    }
  }
  return false;
}
