import type { ReactNode } from "react";
import { useFloatingDock } from "@/hooks/useFloatingDock";
import { SearchField, type SearchFieldProps } from "@/components/SearchField";

// Keep one input mounted as its layout moves between mobile and desktop.
export function FloatingSearch({ action, desktop, children, ...search }: SearchFieldProps & {
  desktop: boolean; action?: ReactNode; children: ReactNode;
}) {
  const dock = useFloatingDock(desktop ? "top" : "bottom");
  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
    <form ref={dock} role="search" aria-label={search.label} className="floating-dock z-20 order-last items-center gap-2 px-4 pt-3 pb-[max(12px,var(--safe-bottom))] md:order-first md:py-2"
      onSubmit={event => { event.preventDefault(); search.inputRef.current?.blur(); }}>
      <SearchField {...search} className="flex-1" />
      {action}
    </form>
    {children}
  </div>;
}
