import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useFloatingDock } from "@/hooks/useFloatingDock";
import { SearchField, type SearchFieldProps } from "@/components/SearchField";

// Keep one input mounted as its layout moves between mobile and desktop.
export function FloatingSearch({ action, desktop, children, ...search }: SearchFieldProps & {
  desktop: boolean; action?: ReactNode; children: ReactNode;
}) {
  const dock = useFloatingDock(desktop ? "top" : "bottom");
  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
    <form ref={dock} role="search" aria-label={search.label} className={cn(
      "floating-dock z-20 items-center gap-2 px-(--pds-space-group)",
      desktop ? "order-first top-(--pds-header-height) py-2" : "pds-search-dock order-last pt-3 pb-[max(0.75rem,var(--safe-bottom))]",
    )}
      onSubmit={event => { event.preventDefault(); search.inputRef.current?.blur(); }}>
      <SearchField {...search} className="flex-1" />
      {action}
    </form>
    {children}
  </div>;
}
