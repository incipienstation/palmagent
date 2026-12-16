import { control } from "@/design-system/controls";
import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { controlSize, elevation, indicator, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";

// Desktop sizes share a scale. Touch devices expand the targets in layout.css.
const buttonVariants = cva(
  cn(control, radius.control, typeStyle.control, "group/button inline-flex shrink-0 items-center justify-center gap-(--pds-space-compact) border border-transparent bg-clip-padding whitespace-nowrap select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--pds-icon-inline) motion-reduce:transition-none motion-reduce:active:translate-y-0"),
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-action-hover active:bg-action-pressed",
        selected: "bg-accent text-accent-foreground active:bg-primary/15",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary active:bg-accent",
        destructive: "bg-danger-subtle text-on-danger-subtle hover:bg-danger-subtle-hover hover:text-on-danger-subtle-hover active:bg-danger-subtle-pressed active:text-on-danger-subtle-pressed",
        outline: "border-border bg-background text-foreground hover:bg-muted aria-expanded:bg-muted active:bg-accent",
        floating: cn(elevation.raised, "border border-border bg-background/70 text-foreground hover:bg-background/85 active:bg-background/90"),
        ghost: "text-foreground hover:bg-muted aria-expanded:bg-muted active:bg-accent",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: cn(controlSize.button, spacing.inset, "has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5"),
        item: cn(radius.row, "h-auto w-full min-w-0 justify-start border-0 p-0 focus-visible:inset-focus [&_svg:not([class*='size-'])]:size-(--pds-item-icon)"),
        title: cn("h-(--pds-touch)", typeStyle.title, "min-w-0 justify-start px-0"),
        navigation: cn(controlSize.large, spacing.row, spacing.inset, radius.row, typeStyle.heading, "w-full justify-start border-transparent [&_svg[data-icon='inline-start']]:size-(--pds-icon-row)"),
        xs: cn(controlSize.compact, spacing.related, typeStyle.caption, "px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3"),
        sm: cn(controlSize.compact, spacing.related, spacing.inset),
        lg: cn(controlSize.large, "px-4"),
        icon: controlSize.icon,
        "icon-lg": cn(controlSize.touch, radius.pill, "p-0 [&_svg:not([class*='size-'])]:size-(--pds-icon-row)"),
        "icon-xs": cn(controlSize.compactIcon, "[&_svg:not([class*='size-'])]:size-3"),
        "icon-sm": cn(controlSize.compactIcon, radius.pill, typeStyle.caption),
      },
      shape: { control: radius.control, pill: radius.pill },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

// Forward the ref to preserve the anchor used by asChild menu and popover triggers.
const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }
>(({ className, variant = "default", size = "default", shape, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp ref={ref} data-slot="button" data-variant={variant} data-size={size} className={cn(
      buttonVariants({ variant, size, shape }),
      variant === "selected" && (size?.startsWith("icon") ? indicator.line : indicator.edge),
      className,
    )} {...props} />
  );
});
Button.displayName = "Button";

const iconSizes = { xs: "icon-xs", sm: "icon-sm", default: "icon", lg: "icon-lg" } as const;

function IconButton({ size = "lg", ...props }: Omit<React.ComponentProps<typeof Button>, "size"> & {
  "aria-label": string;
  size?: keyof typeof iconSizes;
}) {
  return <Button type="button" variant="ghost" size={iconSizes[size]} shape="pill" {...props} />;
}

export { Button, IconButton, buttonVariants };
