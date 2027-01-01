import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { controlSize, spacing, typeStyle } from "../tokens/foundations";
import { lineLimit, Text, type LineLimit } from "./layout";

type ContentProps = {
  label: ReactNode;
  labelLines?: LineLimit;
  description?: ReactNode;
  descriptionLines?: LineLimit;
  status?: ReactNode;
  value?: ReactNode;
  as?: "span" | "div";
};
export type ItemProps = ContentProps & {
  start?: ReactNode;
  end?: ReactNode;
  align?: "start" | "center";
  inset?: boolean;
};

export const itemLayout = cn(controlSize.row, "gap-(--pds-item-gap) py-(--pds-item-padding)");

// The host owns focus and activation. Use phrasing content for every slot inside a button.
export function Item({ start, end, align = "center", inset = true, as: Box = "span", ...content }: ItemProps) {
  return <Box data-slot="item" className={cn("flex min-w-0 flex-1 text-left", itemLayout,
    align === "start" ? "items-start" : "items-center", inset && "px-(--pds-item-inset)")}>
    {start && <Box data-slot="item-start" className="flex shrink-0 items-center [&_svg]:size-(--pds-item-icon)">{start}</Box>}
    <ItemContent as={Box} {...content} />
    {end && <Box data-slot="item-end" className="flex shrink-0 items-center">{end}</Box>}
  </Box>;
}

export function ItemContent({ label, labelLines, description, descriptionLines, value, status, as: Box = "span" }: ContentProps) {
  return <Box className={cn(spacing.tight, "flex min-w-0 flex-1 flex-col")}>
    <Box className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-(--pds-item-gap) gap-y-(--pds-space-tight)">
      <Box className={lineLimit(labelLines) ?? "min-w-0 whitespace-normal wrap-anywhere"}>{label}</Box>
      {value != null && <Text variant="detail" tone="muted" className="min-w-0 whitespace-normal wrap-anywhere">{value}</Text>}
    </Box>
    {description && <Box className={cn(typeStyle.note, "text-muted-foreground",
      lineLimit(descriptionLines) ?? "whitespace-normal wrap-anywhere")}>{description}</Box>}
    {status && <Box className={cn(typeStyle.note, "whitespace-normal wrap-anywhere")}>{status}</Box>}
  </Box>;
}
