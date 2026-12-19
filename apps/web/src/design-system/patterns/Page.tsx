import type { ComponentProps, ReactNode } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { spacing } from "../tokens/foundations";
import { HeaderActions, HeaderTitle, NavigationHeader } from "./NavigationHeader";

const widths = {
  detail: "max-w-(--pds-page-detail)",
  standard: "max-w-(--pds-page-standard)",
  room: "max-w-(--pds-page-room)",
  list: "max-w-(--pds-page-list)",
};

export function Page({ width = "standard", children }: { width?: keyof typeof widths; children: ReactNode }) {
  return <div className={cn("mx-auto flex h-full min-h-0 min-w-0 flex-col", widths[width])}>{children}</div>;
}

// Equal flexible sides keep short titles centered. Long titles can borrow
// unused space without shrinking either action.
export function CenteredHeader({ leading, children, trailing, className, floating }: {
  leading?: ReactNode; children: ReactNode; trailing?: ReactNode; className?: string; floating?: boolean;
}) {
  return <NavigationHeader floating={floating} className={cn("mx-auto grid w-full grid-cols-[1fr_minmax(0,max-content)_1fr] items-center", spacing.compact, className)}>
    <div>{leading}</div>
    <HeaderTitle className="justify-self-center items-center text-center">{children}</HeaderTitle>
    <div className="flex justify-end">{trailing && <HeaderActions>{trailing}</HeaderActions>}</div>
  </NavigationHeader>;
}

// Detail pages own one persistent viewport. Hidden settings panes retain their scroll and drafts.
export function PageBody({ children, hidden, viewportProps, ...props }: Pick<ComponentProps<typeof ScrollArea>, "viewportProps" | "hidden" | "children">) {
  return <ScrollArea {...props} hidden={hidden} className={cn("flex-1", hidden && "hidden")}
    viewportProps={{ ...viewportProps, className: cn("scroll-pt-(--pds-header-height)", viewportProps?.className) }}
    contentClassName={cn("mx-auto flex w-full flex-col px-(--pds-space-group) pt-[calc(var(--pds-header-height)+0.25rem)] pb-[calc(1.5rem+var(--safe-bottom))]", spacing.section, widths.detail)}>
    {children}
  </ScrollArea>;
}
