import { useRef, useLayoutEffect, type ComponentProps, type ReactNode } from "react";
import { useListPosition } from "@/hooks/useListPosition";
import { NavigationList } from "@/design-system/patterns/Navigation";
import { ScrollArea } from "@/components/ui/scroll-area";

// Keep filters and actions in the keyboard scope but outside the scrolling rows.
export function DetailList({ header, footer, scrollKey, activeId, grouped, children, ...props }: {
  header?: ReactNode; footer?: ReactNode; scrollKey?: string; activeId?: string; grouped?: boolean;
} & Pick<ComponentProps<typeof NavigationList>, "ref" | "children" | "onCancel" | "openOnRight">) {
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
    if (row.top < bounds.top) pane.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) pane.scrollTop += row.bottom - bounds.bottom;
  }, [activeId, scrollKey]);

  return <NavigationList {...props} className="flex min-h-0 flex-1 flex-col">
    {header}
    <ScrollArea className="flex-1" contentClassName={grouped ? "pb-3" : "p-2 pt-1"} viewportProps={{ ref: viewport }}>
      {children}
    </ScrollArea>
    {footer}
  </NavigationList>;
}
