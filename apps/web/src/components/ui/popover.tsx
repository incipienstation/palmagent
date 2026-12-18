import { BackLayerScope, useBackDismiss } from "@/hooks/useBackLayer";
import * as React from "react"
import { elevation, radius, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils"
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
        onCloseAutoFocus={event => {
          // Focus restoration runs after unmount. Keep a new focus chosen during that gap.
          const active = document.activeElement;
          if (active && active !== document.body && active !== document.documentElement) event.preventDefault();
        }}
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

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-1 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <div
      data-slot="popover-title"
      className={cn(typeStyle.heading, className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverAnchor,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
}
