import { useEffectEvent, useLayoutEffect, useState } from "react";

// Navigation follows the window. Panels inside a workspace use its remaining
// width, so collapsing the secondary list can make room for a second pane.
export const desktopQuery = "(min-width: 768px)";

export function useDesktop(beforeChange?: () => void) {
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches);
  const prepare = useEffectEvent(() => beforeChange?.());
  useLayoutEffect(() => {
    const media = window.matchMedia(desktopQuery);
    const sync = () => {
      prepare();
      setDesktop(media.matches);
    };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return desktop;
}
