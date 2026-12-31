import { OverlayHeader } from "@/design-system/patterns/OverlayHeader";
import { OverlayActions } from "@/design-system/patterns/OverlayActions";
import { useBlockNavigationGestures } from "@/NavigationGestureProvider";
import { BackLayerScope, useBackDismiss } from "@/hooks/useBackLayer";
import { useDesktop } from "@/hooks/useDesktop";
import { returnFocusTo, type FocusReturn } from "@/design-system/patterns/FocusReturn";
import * as React from "react";
import { ScrollArea } from "./scroll-area";
import { Drawer as DrawerPrimitive } from "vaul";

import { X } from "lucide-react";
import { IconButton } from "./button";
import { elevation, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

const CenteredOverlay = React.createContext(false);

// Keep the same primitive mounted across the breakpoint. Edge panels retain
// their direction. The app viewport already accounts for the virtual keyboard.
function Drawer(props: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  useBlockNavigationGestures(back.open && props.modal !== false);
  const desktop = useDesktop();
  const bottom = !props.direction || props.direction === "bottom";
  const centered = bottom && desktop;
  return <BackLayerScope depth={depth}>
    <CenteredOverlay.Provider value={centered}>
      <DrawerPrimitive.Root data-slot="drawer" autoFocus={bottom} {...props} {...back} handleOnly={centered || props.handleOnly}
        repositionInputs={bottom ? false : props.repositionInputs} />
    </CenteredOverlay.Provider>
  </BackLayerScope>;
}

function DrawerTrigger(props: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />;
}

function DrawerPortal(props: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />;
}

function DrawerClose(props: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />;
}

function DrawerOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      className={cn("fixed inset-0 z-(--pds-layer-portal) bg-black/25 supports-backdrop-filter:backdrop-blur-[1px]", className)}
      {...props}
    />
  );
}

const ShowClose = React.createContext(false);

function DrawerCloseButton({ label = "Close", ref }: { label?: string; ref?: React.Ref<HTMLButtonElement> }) {
  return <DrawerClose asChild><IconButton ref={ref} aria-label={label}><X /></IconButton></DrawerClose>;
}

function DrawerContent({
  className,
  children,
  side = "bottom",
  size = "content",
  showClose = true,
  returnFocus, onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content> & { side?: "bottom" | "left" | "right"; size?: "content" | "panel"; showClose?: boolean; returnFocus?: FocusReturn }) {
  const centered = React.useContext(CenteredOverlay) && side === "bottom";
  return (
    <DrawerPortal>
      <DrawerOverlay data-centered={centered || undefined} />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        data-side={side}
        data-centered={centered || undefined}
        onCloseAutoFocus={returnFocusTo(returnFocus, onCloseAutoFocus)}
        className={cn(
          elevation.panel, "responsive-drawer fixed z-(--pds-layer-portal) flex min-h-0 flex-col bg-popover text-sm text-popover-foreground",
          side === "left" ? "inset-y-0 left-0 h-app w-[min(88vw,340px)] border-r border-border" : side === "right" ? "inset-y-0 right-0 h-app w-full border-l border-border pt-[var(--safe-top,0px)] pb-[var(--safe-bottom,0px)] sm:max-w-2xl" : "inset-x-0 bottom-[var(--keyboard-inset,0px)] mx-auto h-auto max-h-[min(90dvh,calc(var(--app-height,100dvh)-16px))] w-full max-w-(--pds-page-standard) rounded-t-(--pds-radius-panel) border border-b-0 border-border pb-[var(--safe-bottom,0px)]",
          side === "bottom" && (size === "panel" ? "h-[680px]" : "max-w-(--pds-page-detail)"),
          className,
        )}
        {...props}
      >
        {side === "bottom" && <div hidden={centered} aria-hidden="true" data-slot="drawer-handle" className="mx-auto mt-2 mb-1 h-1 w-9 shrink-0 rounded-full bg-input" />}
        <ShowClose.Provider value={showClose}>{children}</ShowClose.Provider>
      </DrawerPrimitive.Content>
    </DrawerPortal>
  );
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn("flex shrink-0 flex-col gap-1 px-4 pt-1 pb-1 md:px-6 md:pt-4", className)}
      {...props}
    />
  );
}

// Use a row for titles with navigation or close controls; long titles wrap.
function DrawerHeaderRow({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="drawer-header-row" className={cn("flex min-h-11 min-w-0 items-center gap-2", className)} {...props} />;
}

// Only the body scrolls. The content owns the viewport cap and safe-area inset,
// so short sheets fit their content and long sheets keep their actions reachable.
function DrawerBody({ className, hidden, ...props }: Omit<React.ComponentProps<typeof ScrollArea>, "contentClassName" | "viewportProps">) {
  return <ScrollArea data-slot="drawer-body" hidden={hidden} className={cn("flex-1", hidden && "hidden")}
    contentClassName={cn("min-w-0 px-4 pt-2 pb-4 md:px-6 md:pt-3 md:pb-5", className)} {...props} />;
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <OverlayActions data-slot="drawer-footer" className={cn("px-4 pt-1 pb-4 md:px-6 md:pb-5", className)} {...props} />;
}

function DrawerTitle({ className, leading, actions, closeRef, closeLabel, ...props }: React.ComponentProps<typeof DrawerPrimitive.Title> & {
  leading?: React.ReactNode; actions?: React.ReactNode; closeRef?: React.Ref<HTMLButtonElement>; closeLabel?: string;
}) {
  const showClose = React.useContext(ShowClose);
  const title = (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn(typeStyle.heading, "min-w-0 flex-1 md:text-xl text-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  );
  if (!showClose && !leading && !actions) return title;
  return <OverlayHeader leading={leading} title={title} actions={actions}
    close={showClose && <DrawerCloseButton ref={closeRef} label={closeLabel} />} />;
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-sm text-muted-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  );
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerCloseButton,
  DrawerContent,
  DrawerHeader,
  DrawerHeaderRow,
  DrawerBody,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
