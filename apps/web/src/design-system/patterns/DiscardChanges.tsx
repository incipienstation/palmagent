import { useRef, useState, type ComponentProps, type RefObject } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { ConfirmDialog } from "./ConfirmDialog";
import type { FocusReturn } from "./FocusReturn";
import { FormOverlay } from "./FormOverlay";

export function DiscardChanges({ open, onOpenChange, onDiscard, returnFocus }: {
  open: boolean; onOpenChange(open: boolean): void; onDiscard(): void; returnFocus: FocusReturn;
}) {
  return <ConfirmDialog open={open} onOpenChange={onOpenChange} returnFocus={returnFocus}
    title="Discard changes?" description="Your edits won’t be saved."
    cancel="Keep editing" confirm="Discard" destructive onConfirm={onDiscard} />;
}

// Only use this for ephemeral edits. Cancel, Escape, outside taps and Back
// go through the same close request. A successful save closes directly.
export function EditSheet({ dirty, onCancel, returnFocus, input, selectOnOpen, busy, ...form }:
  ComponentProps<typeof FormOverlay> & {
    dirty: boolean; onCancel(): void; onSubmit(): void; returnFocus: FocusReturn;
    input: RefObject<HTMLInputElement | null>; selectOnOpen?: boolean;
  }) {
  const [confirm, setConfirm] = useState(false);
  const lastField = useRef<HTMLElement | null>(null);
  return <Sheet open dismissible={!busy} handleOnly={dirty} onOpenChange={open => {
    if (open || busy) return;
    if (dirty) setConfirm(true);
    else onCancel();
  }}>
    <SheetContent showClose={false} aria-describedby={undefined} className="max-w-sm" returnFocus={returnFocus}
      onFocusCapture={({ target }) => {
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) lastField.current = target;
      }}
      onEscapeKeyDown={event => {
        if (confirm) { event.preventDefault(); setConfirm(false); }
      }}
      onOpenAutoFocus={event => {
        event.preventDefault();
        input.current?.focus({ preventScroll: true });
        if (selectOnOpen && window.matchMedia("(pointer: fine)").matches) input.current?.select();
      }}>
      <FormOverlay cancel="Cancel" {...form} busy={busy} />
    </SheetContent>
    <DiscardChanges open={confirm} onOpenChange={setConfirm} onDiscard={onCancel} returnFocus={() => lastField.current ?? input.current} />
  </Sheet>;
}
