import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { elevation, motion, radius, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

// Card content owns its padding.
const cardVariants = cva(
  cn(radius.surface, elevation.raised, typeStyle.detail, "border-border bg-card text-card-foreground ring-1 ring-foreground/5 dark:ring-foreground/10"),
  {
    variants: {
      variant: {
        default: "",
        // Tap feedback for a card wrapped in a <button> (e.g. priority Inbox
        // rows). No hover-lift — this is a touch-first app.
        interactive: cn(motion.feedback, "transition-colors active:bg-accent"),
        // Status-tinted left rail + faint tinted bg for awaiting_* surfaces.
        // Consumer injects the rail color via className (e.g.
        // `border-l-status-input bg-status-input-subtle`).
        attention: "border-l-[3px]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Card({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
  return <div data-slot="card" className={cn(cardVariants({ variant }), className)} {...props} />;
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("flex flex-col gap-1.5 p-4", className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("font-heading text-base leading-5 font-medium text-card-foreground", className)}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("p-4 pt-0", className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="card-footer" className={cn("flex items-center gap-2 p-4 pt-0", className)} {...props} />
  );
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter, cardVariants };
