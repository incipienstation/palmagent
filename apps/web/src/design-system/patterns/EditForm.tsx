import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";

type State = { busy?: boolean; disabled?: boolean; errors?: Record<string, string | undefined> };
const EditState = createContext<State>({});

// Field IDs link validation, error text and focus. The feature owns draft
// lifetime, the request and its failure state.
export function EditForm({ busy, disabled, errors, onSubmit, ...props }: State &
  Pick<ComponentProps<"form">, "aria-label" | "className" | "children"> & { onSubmit(): void }) {
  const [attempted, setAttempted] = useState(false);
  return <EditState.Provider value={{ busy, disabled, errors: attempted ? errors : undefined }}>
    <form {...props} aria-busy={busy} onKeyDown={event => {
      if (event.key === "Enter" && event.currentTarget.contains(event.target as Node)
        && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
    }} onSubmit={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (busy || disabled) return;
      const invalid = Object.keys(errors ?? {}).find(id => errors?.[id]);
      if (invalid) {
        setAttempted(true);
        const field = event.currentTarget.elements.namedItem(invalid);
        if (field instanceof HTMLElement) field.focus();
        return;
      }
      setAttempted(false);
      onSubmit();
    }} />
  </EditState.Provider>;
}

export function EditField(props: ComponentProps<typeof FormField> & { id: string }) {
  const { busy, errors } = useContext(EditState);
  return <FormField {...props} className={cn("[&_[aria-invalid=true]:focus-visible]:outline-destructive [&_[aria-invalid=true]:focus-visible]:-outline-offset-1", props.className)}
    disabled={busy || props.disabled} error={errors?.[props.id] || props.error} />;
}

export function FormActions({ action, label, inline, cancel }: {
  action: string; label?: string; inline?: boolean; cancel?: ReactNode;
}) {
  const { busy, disabled } = useContext(EditState);
  return <>
    {cancel}
    <Button type="submit" variant={inline ? "outline" : "default"} shape={inline ? "control" : "pill"}
      pending={!!busy} disabled={disabled} aria-label={label}>
      {action}
    </Button>
  </>;
}
