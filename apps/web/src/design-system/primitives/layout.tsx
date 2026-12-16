import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { iconSize, radius, spacing, typeStyle, type Density } from "../tokens/foundations";

export function Text({ variant = "body", muted, className, ...props }: ComponentProps<"span"> & {
  variant?: keyof typeof typeStyle; muted?: boolean;
}) {
  return <span className={cn(typeStyle[variant], muted && "text-muted-foreground", className)} {...props} />;
}

export function Icon({ icon: Glyph, size = "row", className, ...props }: Omit<ComponentProps<LucideIcon>, "size"> & {
  icon: LucideIcon; size?: keyof typeof iconSize;
}) {
  return <Glyph aria-hidden className={cn("shrink-0", iconSize[size], className)} {...props} />;
}

type LayoutProps = ComponentProps<"div"> & { asChild?: boolean; density?: Density };
type FlowProps = LayoutProps & { gap?: Exclude<keyof typeof spacing, "inset"> | "none" };

function Flow({ inline, gap = "compact", asChild, density, className, ...props }: FlowProps & { inline?: boolean }) {
  const Component = asChild ? Slot.Root : "div";
  return <Component data-pds-density={density} className={cn("flex min-w-0", inline ? "items-center" : "flex-col",
    gap === "none" ? "gap-0" : spacing[gap], className)} {...props} />;
}

export function Stack(props: FlowProps) {
  return <Flow {...props} />;
}

export function Inline(props: FlowProps & { wrap?: boolean }) {
  const { wrap, className, ...rest } = props;
  return <Flow inline className={cn(wrap && "flex-wrap", className)} {...rest} />;
}

export function Surface({ asChild, density, className, ...props }: LayoutProps) {
  const Component = asChild ? Slot.Root : "div";
  return <Component data-pds-density={density} className={cn("min-w-0 bg-card", radius.surface, className)} {...props} />;
}
