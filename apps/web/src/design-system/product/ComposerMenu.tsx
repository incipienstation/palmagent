import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/shared/lib/utils";
import { Popover, PopoverAnchor, PopoverContent } from "@/shared/ui/popover";

// A touch on a picker during editing must not interrupt the native IME.
// Desktop quick settings also open directly, including from the keyboard.
export function useComposerMenu(direct = false) {
  const anchor = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTextAreaElement | null>(null);
  const [open, setOpen] = useState(false);
  const trigger = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      const active = document.activeElement;
      const dock = event.currentTarget.closest(".floating-dock");
      editor.current = (direct || event.pointerType === "touch") && active instanceof HTMLTextAreaElement && dock?.contains(active)
        ? active : null;
      if (editor.current) event.preventDefault();
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      if (!event.detail || document.activeElement !== editor.current) editor.current = null;
      if (!direct && !editor.current) return;
      event.preventDefault();
      anchor.current = event.currentTarget;
      setOpen(true);
    },
  };

  useLayoutEffect(() => {
    const input = editor.current;
    if (!open || !input) return;
    const close = () => setOpen(false);
    function guard(event: KeyboardEvent) {
      if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    input.addEventListener("keydown", guard);
    // Let the React root commit the new value before we dismiss the menu.
    // Closing on the textarea itself can restore the previous controlled value.
    function edited(event: Event) {
      if (event.target === input) close();
    }
    document.addEventListener("input", edited);
    return () => {
      input.removeEventListener("keydown", guard);
      document.removeEventListener("input", edited);
    };
  }, [open]);

  return { anchor, editor, open, setOpen, trigger, direct };
}

export function ComposerMenu({ menu, label, compact, children }: {
  menu: ReturnType<typeof useComposerMenu>; label: string; compact?: boolean; children: ReactNode;
}) {
  return <Popover open={menu.open} onOpenChange={menu.setOpen}>
    <PopoverAnchor virtualRef={menu.anchor} />
    {/* Keep this surface through click. Closing on pointerdown would let the
        same tap activate Send (or another control) underneath the menu. */}
    {menu.open && createPortal(<div aria-hidden className="fixed inset-0 z-(--pds-layer-scrim) touch-none"
      onPointerDown={event => event.preventDefault()}
      onMouseDown={event => event.preventDefault()}
      onClick={event => { event.stopPropagation(); menu.setOpen(false); }} />, document.body)}
    <PopoverContent side="top" align={compact ? "center" : "end"} collisionPadding={8} aria-label={label}
      className={cn(compact ? "w-60" : "w-72",
        "max-h-[min(var(--radix-popover-content-available-height),var(--app-height,100dvh)-1rem)] max-w-[calc(100vw-1rem)] gap-1 overflow-y-auto overscroll-contain rounded-(--pds-radius-large) p-2",
        "[&_[role=option]]:text-base [&_[aria-selected=true]]:bg-transparent [&_[aria-selected=true]]:text-foreground [&_[aria-selected=true]_svg]:text-foreground")}
      onOpenAutoFocus={event => { if (menu.editor.current) event.preventDefault(); }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (!menu.editor.current && document.activeElement === document.body) menu.anchor.current?.focus({ preventScroll: true });
      }}
      onPointerDownOutside={event => event.preventDefault()}
      onMouseDown={event => { if (menu.editor.current) event.preventDefault(); }}
      onPointerDown={event => { if (menu.editor.current) event.preventDefault(); }}>
      {children}
    </PopoverContent>
  </Popover>;
}
