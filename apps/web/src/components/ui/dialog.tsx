import { OverlayHeader } from "@/design-system/patterns/OverlayHeader";
import { returnFocusTo, type FocusReturn } from "@/design-system/patterns/FocusReturn";
import { OverlayActions } from "@/design-system/patterns/OverlayActions";
import { useBlockNavigationGestures } from "@/NavigationGestureProvider";
import { BackLayerScope, useBackDismiss } from "@/hooks/useBackLayer";
import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";

import { IconButton } from "./button";
import { ScrollArea } from "./scroll-area";
import { elevation, radius, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  useBlockNavigationGestures(back.open && props.modal !== false);
  return <BackLayerScope depth={depth}><DialogPrimitive.Root data-slot="dialog" {...props} {...back} /></BackLayerScope>;
}

function DialogTrigger(props: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-(--pds-layer-portal) bg-black/25 supports-backdrop-filter:backdrop-blur-[1px] pds-backdrop",
        className,
      )}
      {...props}
    />
  );
}

const ShowClose = React.createContext(false);

function DialogContent({
  className,
  children,
  showClose = true,
  layout = "panel",
  returnFocus, onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { showClose?: boolean; layout?: "panel" | "page"; returnFocus?: FocusReturn }) {
  return (
    <DialogPortal>
      {layout === "page" ? <DialogPrimitive.Overlay className="fixed inset-0 z-(--pds-layer-portal)" /> : <DialogOverlay />}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        onCloseAutoFocus={returnFocusTo(returnFocus, onCloseAutoFocus)}
        className={cn(
          layout === "page"
            ? "fixed inset-x-0 top-0 z-(--pds-layer-portal) flex h-app flex-col overflow-hidden bg-background text-foreground"
            : cn(radius.panel, elevation.panel,
              "fixed top-[calc(var(--visual-top,0px)+var(--app-height,100dvh)/2)] left-1/2 z-(--pds-layer-portal) flex max-h-[calc(var(--app-height,100dvh)-2rem)] flex-col overflow-hidden w-[calc(100%-2rem)] max-w-[400px] -translate-x-1/2 -translate-y-1/2 gap-3 bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/5 sm:p-6 dark:ring-foreground/10 pds-reveal"),
          className,
        )}
        {...props}
      >
        <ShowClose.Provider value={showClose}>{children}</ShowClose.Provider>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogBody(props: React.ComponentProps<typeof ScrollArea>) {
  return <ScrollArea data-slot="dialog-body" {...props} />;
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex shrink-0 flex-col gap-1.5", className)} {...props} />;
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <OverlayActions data-slot="dialog-footer" className={cn("[&>button]:w-full sm:[&>button]:w-auto", className)} {...props} />;
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  const showClose = React.useContext(ShowClose);
  const title = <DialogPrimitive.Title data-slot="dialog-title" className={cn(typeStyle.heading, "text-foreground", className)} {...props} />;
  return showClose ? <OverlayHeader title={title} close={
    <DialogClose asChild><IconButton aria-label="Close"><X /></IconButton></DialogClose>
  } /> : title;
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogTrigger,
  DialogPortal,
  DialogClose,
  DialogOverlay,
  DialogContent,
  DialogBody,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
