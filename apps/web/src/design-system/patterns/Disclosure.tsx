import type { ComponentProps } from "react";
import { ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { controlSize, iconSize, motion, radius } from "../tokens/foundations";

type Props = ComponentProps<typeof Collapsible>;
export type DisclosureState = { open?: undefined; onOpenChange?: Props["onOpenChange"] } | { open: boolean; onOpenChange: NonNullable<Props["onOpenChange"]> };

export function Disclosure({ className, ...props }: Omit<Props, "open"> & DisclosureState) {
  return <Collapsible className={cn("min-w-0", className)} {...props} />;
}

// Row triggers can supply their own icon and layout. Keep sibling controls
// such as a switch or a menu outside the button in either presentation.
export function DisclosureTrigger({ className, children, asChild, ...props }: ComponentProps<typeof CollapsibleTrigger>) {
  if (asChild) return <CollapsibleTrigger asChild className={className} {...props}>{children}</CollapsibleTrigger>;
  return <CollapsibleTrigger type="button" className={cn(controlSize.target, radius.small,
    "group/disclosure flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-1 text-left text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:control-focus", className)}
    {...props}>
    {children}
    <ChevronRight aria-hidden className={cn(iconSize.inline, motion.slide, "shrink-0 transition-transform group-aria-expanded/disclosure:rotate-90")} />
  </CollapsibleTrigger>;
}

export function DisclosureContent({ className, animate, ...props }: ComponentProps<typeof CollapsibleContent> & { animate?: boolean }) {
  return <CollapsibleContent className={cn("min-w-0",
    animate && "overflow-hidden [animation-duration:var(--pds-duration-reveal)] [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up motion-reduce:animate-none",
    className)} {...props} />;
}
