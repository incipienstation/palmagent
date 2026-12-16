import { useBlockNavigationGestures } from "@/NavigationGestureProvider";
import { BackLayerScope, useBackDismiss } from "@/hooks/useBackLayer";
import * as React from "react";
import { ScrollArea } from "./scroll-area";
import { Drawer as DrawerPrimitive } from "vaul";

import { X } from "lucide-react";
import { IconButton } from "./button";
import { elevation, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

// Keep one primitive tree through viewport changes so drafts, focus and scroll survive.
const desktopQuery = "(min-width: 640px)";
const subscribeDesktop = (notify: () => void) => {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const isDesktop = () => window.matchMedia(desktopQuery).matches;
function Drawer(props: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  useBlockNavigationGestures(back.open && props.modal !== false);
  const desktop = React.useSyncExternalStore(subscribeDesktop, isDesktop, () => false);
  const centered = desktop && (!props.direction || props.direction === "bottom");
  return <BackLayerScope depth={depth}><DrawerPrimitive.Root data-slot="drawer" {...props} {...back}
    handleOnly={centered || props.handleOnly} repositionInputs={centered ? false : props.repositionInputs} /></BackLayerScope>;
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
      className={cn("fixed inset-0 z-(--pds-layer-portal) bg-black/30 supports-backdrop-filter:backdrop-blur-sm", className)}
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
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content> & { side?: "bottom" | "left" | "right"; size?: "content" | "panel"; showClose?: boolean }) {
  return (
    <DrawerPortal>
      <DrawerOverlay />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        data-side={side}
        className={cn(
          elevation.panel, "responsive-drawer fixed z-(--pds-layer-portal) flex min-h-0 flex-col bg-popover text-sm text-popover-foreground",
          side === "left" ? "inset-y-0 left-0 h-app w-[min(88vw,340px)] border-r border-border" : side === "right" ? "inset-y-0 right-0 h-app w-full border-l border-border pt-[var(--safe-top,0px)] pb-[var(--safe-bottom,0px)] sm:max-w-2xl" : "inset-x-0 bottom-0 mx-auto h-auto max-h-[min(90dvh,calc(var(--app-height,100dvh)-16px))] w-full max-w-[720px] rounded-t-(--pds-radius-panel) border border-b-0 border-border pb-[var(--safe-bottom,0px)]",
          side === "bottom" && size === "panel" && "h-[680px]",
          className,
        )}
        {...props}
      >
        {side === "bottom" && <div aria-hidden="true" data-slot="drawer-handle" className="mx-auto mt-2 mb-1 h-1 w-9 shrink-0 rounded-full bg-input sm:hidden" />}
        <ShowClose.Provider value={showClose}>{children}</ShowClose.Provider>
      </DrawerPrimitive.Content>
    </DrawerPortal>
  );
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn("flex shrink-0 flex-col gap-1 px-4 pt-2 pb-1", className)}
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
    contentClassName={cn("min-w-0 px-4 pt-3 pb-4", className)} {...props} />;
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn(
        "flex shrink-0 flex-col-reverse gap-2 px-4 pt-1 pb-4 sm:flex-row sm:flex-wrap sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}

function DrawerTitle({ className, ...props }: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  const showClose = React.useContext(ShowClose);
  const title = (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn(typeStyle.heading, "min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  );
  // Keep the close target in the title row, below the handle or device safe area.
  return showClose ? <DrawerHeaderRow>{title}<DrawerCloseButton /></DrawerHeaderRow> : title;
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
