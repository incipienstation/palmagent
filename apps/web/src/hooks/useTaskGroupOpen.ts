import { useState } from "react";

// Search results mount with no preference so they open without changing saved groups.
export function useTaskGroupOpen(key?: string) {
  const [open, setOpen] = useState(() => {
    try { return !key || localStorage.getItem(key) !== "collapsed"; }
    catch { return true; }
  });
  function toggle(next: boolean) {
    setOpen(next);
    if (!key) return;
    try {
      if (next) localStorage.removeItem(key);
      else localStorage.setItem(key, "collapsed");
    } catch { /* Keep the header usable when storage is unavailable. */ }
  }
  return [open, toggle] as const;
}
