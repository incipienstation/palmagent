import type { ReactNode } from "react";
import { SheetBody, SheetClose, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ActionFeedback } from "./Feedback";
import { EditForm, FormActions } from "./EditForm";

type Props = {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  action: string;
  cancel?: string;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  errors?: Record<string, string | undefined>;
  onSubmit?(): void;
};

// Keep actions outside the scrollport. Editors that apply changes immediately
// have a Done action and no nested form.
export function FormOverlay({ title, description, children, action, cancel, busy, disabled, error, errors, onSubmit }: Props) {
  const body = <SheetBody data-slot={onSubmit ? "form-scroll" : "settings-scroll"} data-vaul-no-drag>
    {onSubmit ? <div className="flex min-w-0 flex-col gap-3">{children}</div> : children}
    <ActionFeedback error={error} pending={!!busy} className="mt-3" />
  </SheetBody>;
  return <>
    <SheetHeader>
      <SheetTitle>{title}</SheetTitle>
      {description && <SheetDescription>{description}</SheetDescription>}
    </SheetHeader>
    {onSubmit ? <EditForm className="contents" busy={busy} disabled={disabled} errors={errors} onSubmit={onSubmit}>
      {body}
      <SheetFooter>
        <FormActions action={action} cancel={cancel &&
          <SheetClose asChild><Button type="button" variant="outline" disabled={busy}>{cancel}</Button></SheetClose>} />
      </SheetFooter>
    </EditForm> : <>
      {body}
      <SheetFooter><SheetClose asChild><Button type="button" disabled={busy}>{action}</Button></SheetClose></SheetFooter>
    </>}
  </>;
}
