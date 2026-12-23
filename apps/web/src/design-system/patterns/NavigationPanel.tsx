import { createContext, useContext, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { DetailList } from "./DetailList";

// Let a view put its existing selection controls in the dock without a second data owner.
export const NavigationTarget = createContext<HTMLDivElement | null>(null);

export function NavigationPanel(props: ComponentProps<typeof DetailList>) {
  const target = useContext(NavigationTarget);
  return target && createPortal(<DetailList {...props} />, target);
}
