import type { ComponentProps, ReactNode } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { spacing } from "../tokens/foundations";

const widths = {
  detail: "max-w-(--pds-page-detail)",
  standard: "max-w-(--pds-page-standard)",
  room: "max-w-(--pds-page-room)",
  list: "max-w-(--pds-page-list)",
};

export function Page({ width = "standard", children }: { width?: keyof typeof widths; children: ReactNode }) {
  return <div className={cn("mx-auto flex h-full min-h-0 min-w-0 flex-col", widths[width])}>{children}</div>;
}

// Reserve both action slots so a missing action never shifts the title.
export function CenteredHeader({ leading, children, trailing, className }: {
  leading?: ReactNode; children: ReactNode; trailing?: ReactNode; className?: string;
}) {
  return <header className={cn("mx-auto grid w-full shrink-0 grid-cols-[var(--pds-touch)_minmax(0,1fr)_var(--pds-touch)] items-center pt-[var(--safe-top)]", spacing.compact, spacing.inset, className)}>
    <div>{leading}</div>
    <div className="flex min-w-0 flex-col items-center text-center">{children}</div>
    <div>{trailing}</div>
  </header>;
}

// Detail pages own one persistent viewport. Hidden settings panes retain their scroll and drafts.
export function PageBody({ children, hidden, ...props }: Pick<ComponentProps<typeof ScrollArea>, "viewportProps" | "hidden" | "children">) {
  return <ScrollArea {...props} hidden={hidden} className={cn("flex-1", hidden && "hidden")}
    contentClassName={cn("mx-auto flex w-full flex-col px-(--pds-space-group) pt-1 pb-[calc(1.5rem+var(--safe-bottom))]", spacing.section, widths.detail)}>
    {children}
  </ScrollArea>;
}
