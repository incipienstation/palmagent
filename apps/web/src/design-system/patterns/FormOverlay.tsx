import { useId, type ReactNode } from "react";
import { SheetBody, SheetClose, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Feedback } from "./Feedback";

type Props = {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  action: string;
  cancel?: string;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  onSubmit?(): void;
};

// Keep the submit button outside the scrolling form. Editors that apply
// changes immediately use a single Done action and no nested form.
export function FormOverlay({ title, description, children, action, cancel, busy, disabled, error, onSubmit }: Props) {
  const id = useId();
  return <>
    <SheetHeader>
      <SheetTitle>{title}</SheetTitle>
      {description && <SheetDescription>{description}</SheetDescription>}
    </SheetHeader>
    <SheetBody data-slot={onSubmit ? "form-scroll" : "settings-scroll"} data-vaul-no-drag>
      {onSubmit ? <form id={id} className="flex min-w-0 flex-col gap-3"
        onKeyDown={event => {
          if (event.key === "Enter" && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
        }}
        onSubmit={event => { event.preventDefault(); if (!busy && !disabled) onSubmit(); }}>
        {children}
      </form> : children}
      {error && <Feedback state="error" className="mt-3">{error}</Feedback>}
    </SheetBody>
    <SheetFooter>
      {cancel && <SheetClose asChild><Button type="button" variant="outline" disabled={busy}>{cancel}</Button></SheetClose>}
      {onSubmit ? <Button type="submit" form={id} aria-busy={busy} disabled={disabled || busy}>{action}</Button>
        : <SheetClose asChild><Button type="button" disabled={busy}>{action}</Button></SheetClose>}
    </SheetFooter>
  </>;
}
