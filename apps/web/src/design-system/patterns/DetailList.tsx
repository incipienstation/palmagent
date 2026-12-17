import type { ComponentProps, ReactNode, Ref } from "react";
import { NavigationList } from "@/components/NavigationSection";
import { ScrollArea } from "@/components/ui/scroll-area";

// Keep filters and actions in the keyboard scope but outside the scrolling rows.
export function DetailList({ header, footer, viewport, grouped, children, ...props }: {
  header?: ReactNode; footer?: ReactNode; viewport?: Ref<HTMLDivElement>; grouped?: boolean;
} & Pick<ComponentProps<typeof NavigationList>, "ref" | "children" | "onCancel">) {
  return <NavigationList {...props} className="flex min-h-0 flex-1 flex-col">
    {header}
    <ScrollArea className="flex-1" contentClassName={grouped ? "pb-3" : "p-2 pt-1"} viewportProps={{ ref: viewport }}>
      {children}
    </ScrollArea>
    {footer}
  </NavigationList>;
}
