import { preserveNewFocus } from "@/shared/ui/focus-return";
import { BackLayerScope, useBackDismiss } from "@/shared/ui/interaction/useBackLayer";
import * as React from "react"
import { elevation, radius } from "@/shared/ui/tokens/foundations";
import { cn } from "@/shared/lib/utils"
import { Popover as PopoverPrimitive } from "radix-ui"

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  const { depth, ...back } = useBackDismiss(props);
  return <BackLayerScope depth={depth}><PopoverPrimitive.Root data-slot="popover" {...props} {...back} /></BackLayerScope>
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        onCloseAutoFocus={preserveNewFocus}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          radius.overlay, elevation.overlay,
          "z-(--pds-layer-portal) flex w-72 origin-(--radix-popover-content-transform-origin) flex-col gap-4 bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/5 outline-hidden dark:ring-foreground/10 pds-reveal",
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

export {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverAnchor,
}
