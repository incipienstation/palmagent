import type { ComponentProps } from "react";
import { ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/shared/ui/collapsible";
import { cn } from "@/shared/lib/utils";
import { controlSize, iconSize, motion, radius } from "./tokens/foundations";

type Props = ComponentProps<typeof Collapsible>;
export type DisclosureState = { open?: undefined; onOpenChange?: Props["onOpenChange"] } | { open: boolean; onOpenChange: NonNullable<Props["onOpenChange"]> };

export function Disclosure({ className, ...props }: Omit<Props, "open"> & DisclosureState) {
  return <Collapsible className={cn("min-w-0", className)} {...props} />;
}

// Row triggers can supply their own icon and layout. Keep sibling controls
// such as a switch or a menu outside the button in either presentation.
export function DisclosureTrigger({ className, children, asChild, row, ...props }: ComponentProps<typeof CollapsibleTrigger> & { row?: boolean }) {
  if (asChild) return <CollapsibleTrigger asChild className={className} {...props}>{children}</CollapsibleTrigger>;
  return <CollapsibleTrigger type="button" className={cn(controlSize.target, radius.small,
    "group/disclosure flex max-w-full min-w-0 cursor-pointer items-center text-left transition-colors outline-none focus-visible:control-focus",
    row ? "w-full justify-between gap-2 py-1 text-foreground hover:bg-muted/60"
      : "w-fit gap-1 text-muted-foreground hover:text-foreground", className)}
    {...props}>
    {children}
    <ChevronRight aria-hidden className={cn(iconSize.inline, motion.slide, row && "text-muted-foreground",
      "shrink-0 transition-transform group-aria-expanded/disclosure:rotate-90")} />
  </CollapsibleTrigger>;
}

export function DisclosureContent({ className, animate, ...props }: ComponentProps<typeof CollapsibleContent> & { animate?: boolean }) {
  return <CollapsibleContent className={cn("min-w-0",
    animate && "overflow-hidden [animation-duration:var(--pds-duration-reveal)] [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up motion-reduce:animate-none",
    className)} {...props} />;
}
