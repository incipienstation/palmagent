import { useLayoutEffect, type RefObject } from "react";
import { onCacheSessionReset } from "../query-lifecycle";

const positions = new Map<string, number>();
onCacheSessionReset(() => positions.clear());

export function useListPosition(scrollRef: RefObject<HTMLDivElement | null>, scrollKey?: string) {
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !scrollKey) return;
    let top = positions.get(scrollKey) ?? 0;
    el.scrollTop = top;
    const remember = () => { top = el.scrollTop; };
    el.addEventListener("scroll", remember, { passive: true });
    return () => {
      el.removeEventListener("scroll", remember);
      positions.delete(scrollKey);
      positions.set(scrollKey, top);
      if (positions.size > 50) positions.delete(positions.keys().next().value!);
    };
  }, [scrollKey]);
}
