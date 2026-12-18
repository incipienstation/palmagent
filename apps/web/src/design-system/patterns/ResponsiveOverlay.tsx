import { createContext, type ComponentProps } from "react";
import { Drawer as Vaul } from "vaul";
import { useBlockNavigationGestures } from "@/NavigationGestureProvider";
import { BackLayerScope, useBackDismiss } from "@/hooks/useBackLayer";
import { useDesktop } from "../screens/responsive";

export const CenteredOverlay = createContext(false);

// Keep the same primitive mounted across the breakpoint. Edge panels retain
// their direction. The app viewport already accounts for the virtual keyboard.
export function ResponsiveOverlay(props: ComponentProps<typeof Vaul.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  useBlockNavigationGestures(back.open && props.modal !== false);
  const desktop = useDesktop();
  const bottom = !props.direction || props.direction === "bottom";
  const centered = bottom && desktop;
  return <BackLayerScope depth={depth}>
    <CenteredOverlay.Provider value={centered}>
      <Vaul.Root data-slot="drawer" autoFocus={bottom} {...props} {...back} handleOnly={centered || props.handleOnly}
        repositionInputs={bottom ? false : props.repositionInputs} />
    </CenteredOverlay.Provider>
  </BackLayerScope>;
}
