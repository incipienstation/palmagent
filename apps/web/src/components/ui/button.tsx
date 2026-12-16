import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { controlSize, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";

// Sizes run taller than stock shadcn: this is a phone-first app, so the
// default hit target is 44px.
const buttonVariants = cva(
  cn(radius.control, typeStyle.control, "group/button inline-flex shrink-0 items-center justify-center gap-1.5 border border-transparent bg-clip-padding whitespace-nowrap transition-all outline-none select-none focus-visible:control-focus active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-40 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 motion-reduce:transition-none motion-reduce:active:translate-y-0"),
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-action-hover active:bg-action-pressed",
        selected: "bg-accent text-accent-foreground border border-transparent active:bg-primary/15",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary active:bg-accent",
        destructive: "bg-danger-subtle text-on-danger-subtle hover:bg-danger-subtle-hover hover:text-on-danger-subtle-hover active:bg-danger-subtle-pressed active:text-on-danger-subtle-pressed",
        outline: "border-border bg-background text-foreground hover:bg-muted aria-expanded:bg-muted active:bg-accent",
        floating: "border border-border bg-background/70 text-foreground shadow-sm hover:bg-background/85 active:bg-background/90",
        ghost: "text-foreground hover:bg-muted aria-expanded:bg-muted active:bg-accent",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: cn(controlSize.button, spacing.inset, "has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5"),
        title: "h-11 min-w-0 justify-start px-0 text-[17px]",
        navigation: cn(spacing.row, spacing.inset, radius.row, "h-12 w-full justify-start border-transparent text-base font-medium [&_svg[data-icon='inline-start']]:size-5"),
        xs: "h-6 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-9 gap-1 px-3 text-sm",
        lg: "h-12 px-4",
        icon: "size-10",
        "icon-lg": cn(controlSize.touch, radius.pill, "p-0 [&_svg:not([class*='size-'])]:size-5"),
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 rounded-full text-[13px]",
      },
    },
    compoundVariants: [
      { variant: "selected", size: "icon-lg", className: "selection-line" },
      { variant: "selected", size: ["default", "navigation"], className: "selection-edge" },
    ],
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
>(({ className, variant = "default", size = "default", asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp ref={ref} data-slot="button" data-variant={variant} data-size={size} className={cn(buttonVariants({ variant, size, className }))} {...props} />
  );
});
Button.displayName = "Button";

function IconButton(props: Omit<React.ComponentProps<typeof Button>, "size"> & { "aria-label": string }) {
  return <Button type="button" variant="ghost" size="icon-lg" {...props} />;
}

export { Button, IconButton, buttonVariants };
