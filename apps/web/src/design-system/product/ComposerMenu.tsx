import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";

// Keep the native editing session (including an unfinished IME composition)
// alive from touch down through selection. Keyboard activation and pointer
// users outside an active draft still get the regular picker and focus order.
export function useComposerMenu() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const trigger = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      const editor = document.activeElement;
      const dock = event.currentTarget.closest(".floating-dock");
      anchor.current = event.pointerType === "touch" && editor instanceof HTMLTextAreaElement && dock?.contains(editor)
        ? event.currentTarget : null;
      if (anchor.current) event.preventDefault();
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      if (!event.detail || anchor.current !== event.currentTarget) return;
      event.preventDefault();
      setOpen(value => !value);
    },
  };
  return { anchor, open, setOpen, trigger };
}

export function ComposerMenu({ menu, label, compact, children }: {
  menu: ReturnType<typeof useComposerMenu>; label: string; compact?: boolean; children: ReactNode;
}) {
  return <Popover open={menu.open} onOpenChange={menu.setOpen}>
    <PopoverAnchor virtualRef={menu.anchor} />
    <PopoverContent side="top" sideOffset={compact ? -36 : 4} align={compact ? "center" : "end"} collisionPadding={8} aria-label={label}
      className={cn(compact ? "w-52" : "w-72", "max-h-[min(var(--radix-popover-content-available-height),var(--app-height,100dvh)-1rem)] max-w-[calc(100vw-1rem)] gap-1 overflow-y-auto overscroll-contain rounded-(--pds-radius-large) p-2 shadow-xl ring-0 [&_[role=option]]:text-base [&_[aria-selected=true]]:bg-transparent [&_[aria-selected=true]]:text-foreground [&_[aria-selected=true]_svg]:text-foreground")}
      onOpenAutoFocus={event => event.preventDefault()}
      onCloseAutoFocus={event => event.preventDefault()}
      onMouseDown={event => event.preventDefault()}
      onPointerDown={event => { if (event.pointerType === "touch") event.preventDefault(); }}
      onInteractOutside={event => {
        if (event.target instanceof Node && menu.anchor.current?.contains(event.target)) event.preventDefault();
      }}>
      {children}
    </PopoverContent>
  </Popover>;
}
