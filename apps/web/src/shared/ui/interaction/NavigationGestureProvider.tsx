import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createNavigationGesturePolicy } from "./navigation-gesture-policy";

const Context = createContext<ReturnType<typeof createNavigationGesturePolicy> | null>(null);

export function NavigationGestureProvider({ children }: { children: ReactNode }) {
  const [policy] = useState(createNavigationGesturePolicy);
  return <Context.Provider value={policy}>{children}</Context.Provider>;
}

// Only a navigation host has a gesture to suppress. Standalone dialogs and
// drawers keep their own focus and dismissal behavior without a host.
export function useBlockNavigationGestures(active: boolean) {
  const policy = useContext(Context);
  useLayoutEffect(() => active ? policy?.acquire() : undefined, [active, policy]);
}

export function useNavigationGesturesBlocked() {
  const policy = useContext(Context);
  if (!policy) throw new Error("Navigation gestures require NavigationGestureProvider");
  return useSyncExternalStore(policy.subscribe, policy.isBlocked, policy.isBlocked);
}
