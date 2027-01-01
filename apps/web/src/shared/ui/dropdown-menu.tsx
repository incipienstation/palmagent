import { preserveNewFocus } from "@/shared/ui/focus-return";
import { BackLayerScope, useBackDismiss } from "@/shared/ui/interaction/useBackLayer";
import * as React from "react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";

import { ScrollArea } from "./scroll-area";
import { menuEvents, menuItem } from "@/shared/ui/controls";
import { elevation } from "@/shared/ui/tokens/foundations";
import { cn } from "@/shared/lib/utils";

// Default to NON-modal. Radix's modal default (`modal={true}`) locks the page by
// setting `body { pointer-events: none }` + a scroll-trap while the menu is open,
// and on touch devices that cleanup can fail to run on close — leaving the whole
// page (the trigger included) untappable until a refresh. Every menu in this
// mobile-first app is a small action menu, so non-modal is both the safe default
// (tap-outside still dismisses; background scroll keeps working) and the fix for
// the "kebab does nothing on tap" mobile lockup. Callers can still opt back in.
// Refs: radix-ui/primitives#3611 (opens only once on mobile), #2580, #2702.
function DropdownMenu({
  modal = false,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  return <BackLayerScope depth={depth}><DropdownMenuPrimitive.Root data-slot="dropdown-menu" modal={modal} {...props} {...back} /></BackLayerScope>;
}

function DropdownMenuTrigger(props: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...menuEvents} {...props} />;
}

function DropdownMenuGroup(props: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  return <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuContent({
  className,
  sideOffset = 6,
  children,
  align = "end",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content" {...menuEvents}
        onCloseAutoFocus={preserveNewFocus}
        sideOffset={sideOffset}
        align={align}
        className={cn(
          "nested-surface", elevation.overlay,
          "z-(--pds-layer-portal) flex max-h-[var(--radix-dropdown-menu-content-available-height)] origin-(--radix-dropdown-menu-content-transform-origin) min-w-[10rem] flex-col overflow-hidden bg-popover text-popover-foreground ring-1 ring-foreground/5 dark:ring-foreground/10 pds-reveal",
          className,
        )}
        {...props}
      >
        <ScrollArea>{children}</ScrollArea>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  inset?: boolean;
  variant?: "default" | "destructive";
  size?: "default" | "lg";
}) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        menuItem, "gap-2 px-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        size === "lg" && "min-h-14 gap-3 [&_svg:not([class*='size-'])]:size-5",
        inset && "pl-8",
        variant === "destructive" && "text-destructive [&_svg]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuSeparator,
};
