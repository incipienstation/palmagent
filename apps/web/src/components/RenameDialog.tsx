import { useEffect, useId, useRef, useState } from "react";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";

export function RenameDialog({ entity, title, onChange, valid, fieldError, error, busy, maxLength, onSave, onCancel, restoreFocus }: {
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
  restoreFocus: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [viewport, setViewport] = useState<{ top: number; maxHeight: number }>();

  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return;
    // iOS may resize only the visual viewport when the keyboard opens.
    const update = () => setViewport({ top: visual.offsetTop + visual.height / 2, maxHeight: Math.max(0, visual.height - 32) });
    update();
    visual.addEventListener("resize", update);
    visual.addEventListener("scroll", update);
    return () => {
      visual.removeEventListener("resize", update);
      visual.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent
        showClose={false}
        aria-describedby={undefined}
        className="flex flex-col overflow-hidden"
        style={viewport}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const input = form.current?.querySelector("input");
          input?.focus({ preventScroll: true });
          if (window.matchMedia("(pointer: fine)").matches) input?.select();
        }}
        onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}
      >
        <DialogHeader><DialogTitle>Rename {entity.toLowerCase()}</DialogTitle></DialogHeader>
        <form ref={form} className="flex min-h-0 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); if (valid && !busy) onSave(); }}>
          <DialogBody className="-mx-1 -mb-1" contentClassName="px-1 pb-1"><FieldGroup>
            <Field data-invalid={!!fieldError || undefined}>
              <FieldLabel htmlFor={id}>{entity} name</FieldLabel>
              <Input
                id={id}
                name="title"
                value={title}
                aria-invalid={!!fieldError || undefined}
                aria-describedby={fieldError ? `${id}-error` : undefined}
                maxLength={maxLength}
                disabled={busy}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
                }}
              />
              {fieldError && <FieldError id={`${id}-error`}>{fieldError}</FieldError>}
            </Field>
          </FieldGroup>{error && <Alert variant="destructive">{error}</Alert>}</DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
            <Button type="submit" disabled={!valid || busy}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
