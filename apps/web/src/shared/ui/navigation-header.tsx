import type { ReactNode } from "react";
import { observeInset } from "@/shared/ui/interaction/useFloatingDock";
import { cn } from "@/shared/lib/utils";

// The header and its scroll viewport share a parent. Keep the last measured
// inset while a pane is hidden, including safe area and text scaling.
function measureHeader(header: HTMLElement | null) {
  if (header) return observeInset(header, "--pds-header-height");
}

type Slot = { children: ReactNode; className?: string };

export function NavigationHeader({ children, className, floating = true }: Slot & { floating?: boolean }) {
  return <header ref={floating ? measureHeader : undefined}
    className={cn("pointer-events-none relative z-(--pds-layer-sticky) shrink-0 px-3 pt-[calc(10px+var(--safe-top))] pb-2.5",
      floating && "pds-navigation-floating", className)}>
    {children}
  </header>;
}

export function HeaderTitle({ children, className }: Slot) {
  return <div className={cn("pds-navigation-control pointer-events-auto relative flex min-h-(--pds-touch) w-fit min-w-0 max-w-full [&>*]:max-w-full flex-col justify-center rounded-full px-3", className)}>
    {children}
  </div>;
}

export function HeaderActions({ children, className }: Slot) {
  return <div role="group" aria-label="Header actions" className={cn(
    "pds-navigation-control pointer-events-auto relative inline-flex shrink-0 items-center rounded-full empty:hidden [&_button]:touch-pan-y",
    className)}>{children}</div>;
}
