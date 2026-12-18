import type { RefObject } from "react";

// Resolve on dismissal. A menu item may already be gone, or a list row
// may have been replaced while a mutation was in flight.
export type FocusReturn = RefObject<HTMLElement | null> | (() => HTMLElement | null);

export function returnFocusTo(target?: FocusReturn, onClose?: (event: Event) => void) {
  if (!target) return onClose;
  return (event: Event) => {
    onClose?.(event);
    if (event.defaultPrevented) return;
    const element = typeof target === "function" ? target() : target.current;
    if (!element?.isConnected || element.matches(":disabled") || !element.getClientRects().length) return;
    event.preventDefault();
    element.focus({ preventScroll: true });
  };
}
