import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { elevation, gaps, iconSize, radius, typeStyle, type Density } from "../tokens/foundations";

export const tones = {
  inherit: "",
  default: "text-foreground",
  strong: "text-strong",
  muted: "text-muted-foreground",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
} as const;
type Tone = keyof typeof tones;

export const weights = {
  regular: "font-normal",
  medium: "font-medium",
  semibold: "font-semibold",
  bold: "font-bold",
} as const;

export type LineLimit = 1 | 2 | 3;
export function lineLimit(lines?: LineLimit) {
  if (!lines) return;
  if (lines === 1) return "block min-w-0 truncate";
  return cn("min-w-0 whitespace-normal wrap-anywhere", lines === 2 ? "line-clamp-2" : "line-clamp-3");
}

type TextProps = ComponentProps<"span"> & {
  asChild?: boolean;
  variant?: keyof typeof typeStyle;
  tone?: Tone;
  weight?: keyof typeof weights;
  lines?: LineLimit;
  tabular?: boolean;
};

export function Text({ asChild, variant = "body", tone = "inherit", weight, lines, tabular, className, ...props }: TextProps) {
  const Component = asChild ? Slot.Root : "span";
  return <Component className={cn(typeStyle[variant], tones[tone], weight && weights[weight],
    lineLimit(lines), tabular && "tabular-nums", className)} {...props} />;
}

type IconProps = Omit<ComponentProps<LucideIcon>, "size"> & {
  icon: LucideIcon;
  size?: keyof typeof iconSize;
  tone?: Tone;
};

export function Icon({ icon: Glyph, size = "row", tone = "inherit", className, ...props }: IconProps) {
  const named = props["aria-label"]?.trim() || props["aria-labelledby"]?.trim();
  return <Glyph aria-hidden={named ? undefined : true} role={named ? "img" : undefined}
    className={cn("shrink-0", iconSize[size], tones[tone], className)} {...props} />;
}

type LayoutProps = ComponentProps<"div"> & { asChild?: boolean; density?: Density };
export type Gap = keyof typeof gaps | "none";
export const alignments = {
  start: "items-start", center: "items-center", end: "items-end", stretch: "items-stretch", baseline: "items-baseline",
} as const;
export const justifications = {
  start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between",
} as const;

type FlowProps = LayoutProps & {
  gap?: Gap;
  align?: keyof typeof alignments;
  justify?: keyof typeof justifications;
};

function Flow({ direction, gap = "compact", align, justify, asChild, density, className, ...props }: FlowProps & { direction: string }) {
  const Component = asChild ? Slot.Root : "div";
  return <Component data-pds-density={density} className={cn("flex min-w-0", direction, align && alignments[align],
    justify && justifications[justify], gap === "none" ? "gap-0" : gaps[gap], className)} {...props} />;
}

export function Stack({ horizontalAt, ...props }: FlowProps & { horizontalAt?: "sm" | "md" }) {
  return <Flow direction={cn("flex-col", horizontalAt === "sm" && "sm:flex-row", horizontalAt === "md" && "md:flex-row")} {...props} />;
}

export function Inline({ wrap, ...props }: FlowProps & { wrap?: boolean }) {
  return <Flow direction={wrap ? "flex-wrap" : ""} align="center" {...props} />;
}

export const fills = {
  card: "bg-card text-card-foreground",
  canvas: "bg-background text-foreground",
  popover: "bg-popover text-popover-foreground",
  plain: "bg-transparent",
} as const;
const paddingClasses = {
  none: "p-0",
  tight: "p-(--pds-space-tight)",
  related: "p-(--pds-space-related)",
  compact: "p-(--pds-space-compact)",
  row: "p-(--pds-space-row)",
  group: "p-(--pds-space-group)",
  section: "p-(--pds-space-section)",
} satisfies Record<Gap, string>;

type SurfaceProps = LayoutProps & {
  variant?: keyof typeof fills;
  padding?: Gap;
  bordered?: boolean;
  radius?: keyof typeof radius | "none";
  elevation?: keyof typeof elevation;
};

export function Surface({ asChild, density, variant = "card", padding, bordered, radius: corner = "surface",
  elevation: level, className, ...props }: SurfaceProps) {
  const Component = asChild ? Slot.Root : "div";
  return <Component data-pds-density={density} className={cn("min-w-0", fills[variant],
    corner === "none" ? "rounded-none" : radius[corner], padding && paddingClasses[padding],
    bordered && "border", level && elevation[level], className)} {...props} />;
}
