import { useId, useRef } from "react";
import { EditSheet } from "@/design-system/patterns/DiscardChanges";
import type { FocusReturn } from "@/design-system/patterns/FocusReturn";
import { EditField } from "@/design-system/patterns/EditForm";
import { Input } from "./ui/input";

export function RenameDialog({ entity, initialTitle, title, onChange, valid, fieldError, error, busy, maxLength, onSave, onCancel, returnFocus }: {
  entity: "Session" | "Terminal";
  initialTitle: string;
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
  return <EditSheet title={"Rename " + entity.toLowerCase()} action="Save" input={input} selectOnOpen
    dirty={title.trim() !== initialTitle.trim()} busy={busy} disabled={!valid} error={error}
    returnFocus={returnFocus} onSubmit={onSave} onCancel={onCancel}>
    <EditField id={id} label={entity + " name"} error={fieldError}>
      <Input ref={input} name="title" value={title} maxLength={maxLength} onChange={event => onChange(event.target.value)} />
    </EditField>
  </EditSheet>;
}
