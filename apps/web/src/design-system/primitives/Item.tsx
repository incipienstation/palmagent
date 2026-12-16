import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { controlSize, spacing, typeStyle } from "../tokens/foundations";
import { Text } from "./layout";

export type ItemProps = {
  start?: ReactNode;
  label: ReactNode;
  description?: ReactNode;
  value?: ReactNode;
  end?: ReactNode;
  truncate?: boolean;
  inset?: boolean;
  as?: "span" | "div";
};

export const itemLayout = cn(controlSize.row, "gap-(--pds-item-gap) py-(--pds-item-padding)");

// Layout only. The host owns semantics, focus and activation. In a button all slots are phrasing content.
export function Item({ start, label, description, value, end, truncate, inset = true, as: Box = "span" }: ItemProps) {
  return <Box data-slot="item" className={cn("flex min-w-0 flex-1 items-center text-left", itemLayout,
    inset && "px-(--pds-item-inset)")}>
    {start && <span data-slot="item-start" className="flex shrink-0 items-center [&_svg]:size-(--pds-item-icon)">{start}</span>}
    <ItemContent as={Box} label={label} description={description} value={value} truncate={truncate} />
    {end && <span className="flex shrink-0 items-center">{end}</span>}
  </Box>;
}

export function ItemContent({ label, description, value, truncate, as: Box = "span" }: Omit<ItemProps, "start" | "end" | "inset">) {
  return <Box className={cn(spacing.tight, "flex min-w-0 flex-1 flex-col")}>
    <Box className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-(--pds-item-gap) gap-y-(--pds-space-tight)">
      <Box className={cn("min-w-0", truncate ? "truncate" : "whitespace-normal wrap-anywhere")}>{label}</Box>
      {value != null && <Text variant="detail" muted className="min-w-0 whitespace-normal wrap-anywhere">{value}</Text>}
    </Box>
    {description && <Box className={cn(typeStyle.note, "text-muted-foreground",
      truncate ? "truncate" : "whitespace-normal wrap-anywhere")}>{description}</Box>}
  </Box>;
}
