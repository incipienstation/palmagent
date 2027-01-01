import { control } from "@/shared/ui/controls";
import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";

import { Spinner, usePendingIndicator } from "./spinner";
import { cn } from "@/shared/lib/utils";
import { controlSize, elevation, radius, spacing, typeStyle } from "@/shared/ui/tokens/foundations";

// Desktop sizes share a scale. Touch devices expand the targets in layout.css.
const buttonVariants = cva(
  cn(control, radius.control, typeStyle.control, "group/button inline-flex shrink-0 items-center justify-center gap-(--pds-space-compact) border border-transparent bg-clip-padding whitespace-nowrap select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--pds-icon-inline) motion-reduce:transition-none motion-reduce:active:translate-y-0"),
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-action-hover active:bg-action-pressed",
        selected: "font-semibold bg-accent text-accent-foreground active:bg-primary/15",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary active:bg-accent",
        destructive: "bg-danger-subtle text-on-danger-subtle hover:bg-danger-subtle-hover hover:text-on-danger-subtle-hover active:bg-danger-subtle-pressed active:text-on-danger-subtle-pressed",
        outline: "border-border bg-background text-foreground hover:bg-muted aria-expanded:bg-muted active:bg-accent",
        floating: cn(elevation.raised, "pds-floating-action border border-border bg-background text-foreground supports-backdrop-filter:bg-background/80 backdrop-blur-md hover:bg-muted active:bg-accent"),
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
      },
      shape: { control: radius.control, pill: radius.pill },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

// Keep the original content in the layout and the accessibility tree throughout the request.
function ButtonContent({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  const visible = usePendingIndicator(pending);
  return <>
    <span className={cn("inline-flex min-w-0 items-center justify-center gap-[inherit]", visible && "opacity-0")}>{children}</span>
    {visible && <span className="pointer-events-none absolute inset-0 grid place-items-center"><Spinner /></span>}
  </>;
}

type ButtonProps = React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> &
  { asChild?: boolean; pending?: boolean };

// Forward the ref to preserve the anchor used by asChild menu and popover triggers.
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", shape, asChild, pending, children, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : "button";
    // A slotted trigger owns its children and disabled behavior.
    const nativePending = asChild ? undefined : pending;
    return <Comp ref={ref} data-slot="button" data-variant={variant} data-size={size}
      className={cn(buttonVariants({ variant, size, shape }), nativePending !== undefined && "relative disabled:aria-busy:opacity-80", className)}
      {...props} {...(nativePending && { "aria-busy": true, disabled: true })}>
      {nativePending === undefined ? children : <ButtonContent pending={nativePending}>{children}</ButtonContent>}
    </Comp>;
  },
);
Button.displayName = "Button";

const iconSizes = {
  xs: cn(controlSize.compactIcon, "[&_svg:not([class*='size-'])]:size-3"),
  sm: cn(controlSize.compactIcon, typeStyle.caption),
  default: controlSize.icon,
  lg: cn(controlSize.touch, "p-0 [&_svg:not([class*='size-'])]:size-(--pds-icon-row)"),
};

function IconButton({ size = "lg", className, ...props }: Omit<ButtonProps, "size"> & {
  "aria-label": string;
  size?: keyof typeof iconSizes;
}) {
  // Icon controls have their own square hit area, independent of text padding.
  return <Button type={props.asChild ? undefined : "button"} variant="ghost" shape="pill" size={null}
    data-size={size === "default" ? "icon" : `icon-${size}`}
    className={cn(iconSizes[size], "data-[variant=selected]:[&_svg]:stroke-[2.5]", className)} {...props} />;
}

export { Button, IconButton };
