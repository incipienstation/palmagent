import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { haptic } from "@/shared/ui/interaction/useLongPress";

const threshold = 52;
type Swipe = {
  id: number; x: number; y: number; arrowY: number;
  horizontal: boolean; ready: boolean; listener: AbortController;
};

export function useSwipeToReply(key: number, reply?: () => void) {
  const start = useRef<Swipe | null>(null);
  const [feedback, setFeedback] = useState<{ offset: number; arrowY: number; ready: boolean }>();

  function cancel() {
    start.current?.listener.abort();
    start.current = null;
    setFeedback(undefined);
  }

  useLayoutEffect(() => {
    cancel();
    return () => start.current?.listener.abort();
  }, [key, !!reply]);

  function down(event: PointerEvent<HTMLElement>) {
    if (!reply || !event.isPrimary || event.pointerType !== "touch" || event.button !== 0) return;
    // Leave wide code, tables and other nested scrolling content to the browser.
    const bubble = event.currentTarget;
    for (let node: Element | null = event.target as Element; node && node !== bubble; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth && /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) return;
    }

    // Center the arrow on the visible part of a long answer.
    const box = bubble.getBoundingClientRect();
    const viewport = bubble.closest("[data-transcript-root]")?.getBoundingClientRect();
    const top = Math.max(box.top, viewport?.top ?? 0);
    const bottom = Math.min(box.bottom, viewport?.bottom ?? window.innerHeight);
    const listener = new AbortController();
    start.current = { id: event.pointerId, x: event.clientX, y: event.clientY, arrowY: (top + bottom) / 2 - box.top,
      horizontal: false, ready: false, listener };
    // A second finger can land outside the bubble. Never turn a pinch into a reply.
    window.addEventListener("pointerdown", cancel, { capture: true, signal: listener.signal });
    window.addEventListener("blur", cancel, { signal: listener.signal });
  }

  function move(event: PointerEvent<HTMLElement>) {
    const origin = start.current;
    if (!origin || event.pointerId !== origin.id) return;
    const dx = event.clientX - origin.x;
    const dy = Math.abs(event.clientY - origin.y);
    if (!origin.horizontal) {
      if (Math.hypot(dx, dy) <= 10) return;
      if (dx <= dy * 1.3) return cancel();
      origin.horizontal = true;
    }
    if (dy > Math.max(24, dx)) return cancel();
    if (dx >= threshold && !origin.ready) haptic("select");
    origin.ready = dx >= threshold;
    // Resist further travel once the reply is armed, especially on outgoing messages.
    const travel = Math.min(dx, threshold) * 0.75 + Math.max(0, dx - threshold) * 0.15;
    setFeedback({ offset: Math.max(0, Math.min(travel, 56)), arrowY: origin.arrowY, ready: origin.ready });
  }

  function up(event: PointerEvent<HTMLElement>) {
    const origin = start.current;
    if (!origin || event.pointerId !== origin.id) return;
    cancel();
    const dx = event.clientX - origin.x;
    if (origin.horizontal && dx >= threshold && dx > Math.abs(event.clientY - origin.y)) reply?.();
  }

  return { down, move, up, cancel, feedback };
}
