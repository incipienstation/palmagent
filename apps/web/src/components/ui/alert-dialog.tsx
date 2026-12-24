import { OverlayActions } from "@/design-system/patterns/OverlayActions";
import { useBlockNavigationGestures } from "@/NavigationGestureProvider";
import { BackLayerScope, useBackDismiss } from "@/hooks/useBackLayer";
import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "radix-ui";

import { dialogBackdrop, dialogPanel } from "@/design-system/controls";
import { typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";
import { ScrollArea } from "./scroll-area";
import { Button } from "@/components/ui/button";

function AlertDialog(props: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  useBlockNavigationGestures(back.open);
  return <BackLayerScope depth={depth}><AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} {...back} /></BackLayerScope>;
}

function AlertDialogTrigger(props: React.ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

function AlertDialogPortal(props: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />;
}

function AlertDialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      className={cn(dialogBackdrop, className)}
      {...props}
    />
  );
}

function AlertDialogContent({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content>) {
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(dialogPanel, "native-scrollbar overflow-y-auto", className)}
        {...props}
      />
    </AlertDialogPortal>
  );
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<typeof ScrollArea>) {
  return <ScrollArea data-slot="alert-dialog-header" contentClassName={cn("flex flex-col gap-1.5", className)} {...props} />;
}

// Declare cancel before action: desktop follows DOM order, mobile shows action first.
function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <OverlayActions data-slot="alert-dialog-footer" className={className} {...props} />;
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(typeStyle.heading, "text-foreground", className)}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("text-sm leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
}

// Callers opt into destructive styling for actions with destructive consequences.
function AlertDialogAction({
  className, variant = "default", size = "default", pending, children, ...props
}: Omit<React.ComponentProps<typeof AlertDialogPrimitive.Action>, "asChild"> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "pending">) {
  return <AlertDialogPrimitive.Action asChild {...props}>
    <Button data-slot="alert-dialog-action" variant={variant} size={size} pending={pending}
      className={cn("w-full sm:w-auto", className)}>{children}</Button>
  </AlertDialogPrimitive.Action>;
}

function AlertDialogCancel({
  className,
  variant = "outline",
  size = "default",
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Cancel> & Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button variant={variant} size={size} asChild>
      <AlertDialogPrimitive.Cancel
        data-slot="alert-dialog-cancel"
        className={cn("w-full sm:w-auto", className)}
        {...props}
      />
    </Button>
  );
}

export {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
};
