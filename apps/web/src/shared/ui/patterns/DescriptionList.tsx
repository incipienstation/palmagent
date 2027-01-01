import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { typeStyle } from "../tokens/foundations";

type Layout = "rows" | "stacked" | "metrics";

// Align short labels across rows. Fall back to pairs on narrow panels so
// paths, commands and identifiers stay selectable without horizontal panning.
export function DescriptionList({ layout = "rows", children }: { layout?: Layout; children: ReactNode }) {
  return <div className="@container/descriptions min-w-0">
    <dl className={cn(typeStyle.detail, "grid min-w-0 gap-x-4 gap-y-3 wrap-anywhere [&_dt]:text-muted-foreground [&_dd]:min-w-0 [&_dd]:text-foreground",
      layout === "rows" && "gap-y-2 @[16rem]/descriptions:grid-cols-[fit-content(40%)_minmax(0,1fr)] @[16rem]/descriptions:[&>div]:col-span-full @[16rem]/descriptions:[&>div]:grid-cols-subgrid",
      layout === "stacked" && "[&_dt]:text-xs [&_dt]:font-medium",
      layout === "metrics" && "grid-cols-2 @[28rem]/descriptions:grid-cols-4 [&_dt]:text-xs [&_dd]:text-base [&_dd]:font-semibold [&_dd]:tabular-nums")}>
      {children}
    </dl>
  </div>;
}

export function Description({ label, children, valueLabel }: { label: ReactNode; children: ReactNode; valueLabel?: string }) {
  return <div className="grid min-w-0 content-start gap-y-0.5">
    <dt>{label}</dt>
    <dd aria-label={valueLabel}>{children}</dd>
  </div>;
}
