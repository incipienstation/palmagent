import type { ReactNode } from "react";
import { HeaderActions } from "./navigation-header";
import { cn } from "@/shared/lib/utils";

// Keep the primitive's own title and dismissal semantics. Only the title yields
// space when navigation and actions share the row.
export function OverlayHeader({ leading, title, actions, close, className }: {
  leading?: ReactNode; title: ReactNode; actions?: ReactNode; close?: ReactNode; className?: string;
}) {
  // With three controls at large text sizes the title needs the full row.
  const stacked = Boolean(leading && actions && close);
  return <div data-slot="overlay-header" className={cn("@container min-w-0 shrink-0", className)}>
    <div className="flex min-h-11 items-center justify-between gap-2 flex-wrap">
      {leading && <div className="flex shrink-0">{leading}</div>}
      <div className={cn("min-w-0 flex-1 wrap-anywhere", stacked && "@max-[18rem]:order-last @max-[18rem]:flex-[0_0_100%]")}>
        {title}
      </div>
      {(actions || close) && <HeaderActions>{actions}{close}</HeaderActions>}
    </div>
  </div>;
}
