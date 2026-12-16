import { useCallback } from "react";
import { useToastObstacle } from "./useToastObstacle";

// A dock and its scroll area share a parent. Only the ends of the scrollable
// content reserve space for controls, including drafts, queue and safe area.
export function useFloatingDock(edge: "top" | "bottom" | null, onResize?: () => void) {
  const obstacle = useToastObstacle();
  return useCallback((dock: HTMLElement | null) => {
    if (!dock) return;
    if (edge !== "top") obstacle(dock);
    if (!edge) return () => obstacle(null);

    const parent = dock.parentElement!;
    const property = "--dock-" + edge;
    const measure = () => {
      parent.style.setProperty(property, dock.offsetHeight + "px");
      onResize?.();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(dock, { box: "border-box" });
    return () => {
      observer.disconnect();
      parent.style.removeProperty(property);
      obstacle(null);
    };
  }, [edge, obstacle, onResize]);
}
