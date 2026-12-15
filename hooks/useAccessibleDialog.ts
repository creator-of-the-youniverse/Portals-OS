import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Module-level LIFO dialog stack so Escape and Tab only apply to the topmost dialog. */
const activeDialogStack: symbol[] = [];

export function getActiveDialogStackDepth(): number {
  return activeDialogStack.length;
}

export interface UseAccessibleDialogOptions {
  isOpen: boolean;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  fallbackReturnFocusRef?: RefObject<HTMLElement | null>;
  onClose?: () => void;
  trapFocus?: boolean;
  restoreFocus?: boolean;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

export function useAccessibleDialog({
  isOpen,
  containerRef,
  initialFocusRef,
  fallbackReturnFocusRef,
  onClose,
  trapFocus = true,
  restoreFocus = true,
}: UseAccessibleDialogOptions) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const trapFocusRef = useRef(trapFocus);
  trapFocusRef.current = trapFocus;

  useEffect(() => {
    if (!isOpen) return;

    const dialogToken = Symbol('accessible-dialog');
    activeDialogStack.push(dialogToken);

    const previouslyFocused =
      restoreFocus && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusTimer = window.setTimeout(() => {
      if (activeDialogStack[activeDialogStack.length - 1] !== dialogToken) return;
      const container = containerRef.current;
      if (!container) return;

      const preferred = initialFocusRef?.current;
      if (preferred && container.contains(preferred)) {
        preferred.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    }, 10);

    const handleKeyDown = (event: KeyboardEvent) => {
      // Strict LIFO gate: only the topmost open dialog handles Escape or Tab trapping.
      if (activeDialogStack[activeDialogStack.length - 1] !== dialogToken) {
        return;
      }

      if (event.key === 'Escape' && onCloseRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }

      if (!trapFocusRef.current || event.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      const idx = activeDialogStack.lastIndexOf(dialogToken);
      if (idx !== -1) {
        activeDialogStack.splice(idx, 1);
      }
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (restoreFocus) {
        const hasSpecificPrevious =
          previouslyFocused &&
          previouslyFocused !== document.body &&
          previouslyFocused !== document.documentElement &&
          document.contains(previouslyFocused);
        const target = hasSpecificPrevious
          ? previouslyFocused
          : fallbackReturnFocusRef?.current && document.contains(fallbackReturnFocusRef.current)
            ? fallbackReturnFocusRef.current
            : null;
        if (target) {
          window.setTimeout(() => {
            target.focus();
          }, 0);
        }
      }
    };
  }, [isOpen, containerRef, initialFocusRef, fallbackReturnFocusRef, restoreFocus]);
}
