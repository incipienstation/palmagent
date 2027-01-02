import { createContext, useContext } from "react";

export const NavigationContext = createContext<{
  openGame?: (trigger: HTMLButtonElement) => void;
  desktop: boolean;
  desktopSidebar: boolean;
  focusSessions?: () => boolean;
  spacesPath: string;
} | null>(null);

export const useAppNavigation = () => useContext(NavigationContext);
