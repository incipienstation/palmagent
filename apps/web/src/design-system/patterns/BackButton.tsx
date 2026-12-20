import type { ComponentProps } from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type BackProps = Pick<ComponentProps<typeof Button>, "ref" | "onClick" | "className" | "disabled"> & {
  "aria-label": string;
  showLabel?: boolean;
};

// Only a floating navigation header supplies glass. A sheet, popover or
// inline action already has a surface and keeps the same full touch target.
export function BackButton({ showLabel, className, ...props }: BackProps) {
  return <Button type="button" variant="ghost" size="icon-lg" shape="pill" data-pds-back=""
    className={cn("pds-navigation-control pointer-events-auto relative z-10 touch-pan-y",
      showLabel && "w-auto gap-1 pl-2 pr-4", className)} {...props}>
    <ChevronLeft aria-hidden className="size-(--pds-icon-row) [.pds-navigation-floating_&]:size-(--pds-icon-action)" strokeWidth={2.25} />
    {showLabel && props["aria-label"]}
  </Button>;
}
