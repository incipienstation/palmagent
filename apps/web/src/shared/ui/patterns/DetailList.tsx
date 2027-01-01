import { useRef, useLayoutEffect, type ComponentProps, type ReactNode } from "react";
import { useListPosition } from "@/shared/ui/interaction/useListPosition";
import { NavigationList } from "@/shared/ui/patterns/Navigation";
import { ScrollArea } from "@/shared/ui/scroll-area";

// Keep filters and actions in the keyboard scope but outside the scrolling rows.
export function DetailList({ header, footer, scrollKey, activeId, grouped, stickyGroups, children, ...props }: {
  header?: ReactNode; footer?: ReactNode; scrollKey?: string; activeId?: string; grouped?: boolean; stickyGroups?: boolean;
} & Pick<ComponentProps<typeof NavigationList>, "ref" | "children" | "onCancel" | "openOnRight" | "wrapDown">) {
  const viewport = useRef<HTMLDivElement>(null);
  useListPosition(viewport, scrollKey);
  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane || !activeId) return;
    // A deep link or Back can change selection after the user scrolled away.
    // Reveal just the current row without scrolling the surrounding workspace.
    const row = pane.querySelector('[aria-current="page"]')?.getBoundingClientRect();
    if (!row) return;
    const bounds = pane.getBoundingClientRect();
    const top = bounds.top + (parseFloat(getComputedStyle(pane).scrollPaddingTop) || 0);
    if (row.top < top) pane.scrollTop += row.top - top;
    else if (row.bottom > bounds.bottom) pane.scrollTop += row.bottom - bounds.bottom;
  }, [activeId, scrollKey]);

  return <NavigationList {...props} className="flex min-h-0 flex-1 flex-col">
    {header}
    <ScrollArea className="flex-1" contentClassName={grouped ? "pb-3" : "p-2 pt-1"} viewportProps={{ ref: viewport,
      className: stickyGroups ? "scroll-pt-(--pds-control-compact)" : undefined }}>
      {children}
    </ScrollArea>
    {footer}
  </NavigationList>;
}
