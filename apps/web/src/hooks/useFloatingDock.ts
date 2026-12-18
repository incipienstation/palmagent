import { useCallback } from "react";
import { useToastObstacle } from "./useToastObstacle";

// Measure the border box so safe areas and changes in text size count.
// A hidden pane retains its inset until it has a measurable size again.
export function observeInset(element: HTMLElement, property: string, onResize?: () => void) {
  const parent = element.parentElement!;
  const measure = () => {
    const height = element.offsetHeight;
    if (!height && !element.getClientRects().length) return;
    parent.style.setProperty(property, height + "px");
    onResize?.();
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element, { box: "border-box" });
  return () => {
    observer.disconnect();
    parent.style.removeProperty(property);
  };
}

// A dock and its scroll area share a parent. Only the ends of the scrollable
// content reserve space for controls, including drafts, queue and safe area.
export function useFloatingDock(edge: "top" | "bottom" | null, onResize?: () => void) {
  const obstacle = useToastObstacle();
  return useCallback((dock: HTMLElement | null) => {
    if (!dock) return;
    if (edge !== "top") obstacle(dock);
    if (!edge) return () => obstacle(null);

    const disconnect = observeInset(dock, "--dock-" + edge, onResize);
    return () => {
      disconnect();
      obstacle(null);
    };
  }, [edge, obstacle, onResize]);
}
