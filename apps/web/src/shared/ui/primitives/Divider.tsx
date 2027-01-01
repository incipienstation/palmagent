import type { ComponentProps } from "react";
import { Separator } from "radix-ui";
import { cn } from "@/shared/lib/utils";

type DividerProps = ComponentProps<typeof Separator.Root> & {
  inset?: "none" | "row" | "content";
  strength?: "default" | "strong";
};

export function Divider({ className, orientation = "horizontal", decorative = true,
  inset = "none", strength = "default", ...props }: DividerProps) {
  const horizontal = orientation === "horizontal";
  return <Separator.Root data-slot="separator" decorative={decorative} orientation={orientation}
    className={cn("shrink-0", strength === "strong" ? "bg-input" : "bg-border",
      horizontal ? "h-px" : "w-px",
      inset === "none" ? (horizontal ? "w-full" : "h-full") :
        horizontal ? "mx-(--pds-item-inset) self-stretch" : "my-(--pds-item-inset) self-stretch",
      horizontal && inset === "content" && "ms-[calc(var(--pds-item-inset)+var(--pds-item-icon)+var(--pds-item-gap))]",
      className)} {...props} />;
}
