import { useId, useRef } from "react";
import { FormOverlay } from "@/design-system/patterns/FormOverlay";
import type { FocusReturn } from "@/design-system/patterns/FocusReturn";
import { Sheet, SheetContent } from "./ui/sheet";
import { FieldGroup, FormField } from "./ui/field";
import { Input } from "./ui/input";

export function RenameDialog({ entity, title, onChange, valid, fieldError, error, busy, maxLength, onSave, onCancel, returnFocus }: {
  entity: "Session" | "Terminal";
  title: string;
  onChange: (title: string) => void;
  valid: boolean;
  fieldError?: string;
  error?: string;
  busy?: boolean;
  maxLength?: number;
  onSave: () => void;
  onCancel: () => void;
  returnFocus: FocusReturn;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return <Sheet open dismissible={!busy} onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    <SheetContent showClose={false} aria-describedby={undefined} className="max-w-sm" returnFocus={returnFocus}
      onOpenAutoFocus={event => {
        event.preventDefault();
        input.current?.focus({ preventScroll: true });
        if (window.matchMedia("(pointer: fine)").matches) input.current?.select();
      }}>
      <FormOverlay title={"Rename " + entity.toLowerCase()} action="Save" cancel="Cancel"
        busy={busy} disabled={!valid} error={error} onSubmit={onSave}>
        <FieldGroup>
          <FormField id={id} label={entity + " name"} error={fieldError} disabled={busy}>
            <Input ref={input} name="title" value={title} maxLength={maxLength} onChange={event => onChange(event.target.value)} />
          </FormField>
        </FieldGroup>
      </FormOverlay>
    </SheetContent>
  </Sheet>;
}
