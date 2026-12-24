import { useId, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SearchField, type SearchFieldProps } from "@/components/ui/search-field";
import { Status } from "./Feedback";
import { ViewState } from "./ViewState";
import { focusOption, OptionList, SelectionContext, type Selection } from "./OptionList";

type PickerProps = {
  title: string; description?: ReactNode; trigger?: ReactNode; children: ReactNode;
  open: boolean; onOpenChange(open: boolean): void;
  selection?: Selection; leading?: ReactNode; actions?: ReactNode; closeLabel?: string;
  closeRef?: RefObject<HTMLButtonElement | null>; header?: ReactNode; footer?: ReactNode;
  size?: "content" | "panel"; onEscapeKeyDown?: ComponentProps<typeof SheetContent>["onEscapeKeyDown"];
};

export function Picker({ title, description, trigger, children, open, onOpenChange, selection, leading, actions,
  closeLabel, closeRef, header, footer, size, onEscapeKeyDown }: PickerProps) {
  const local = useRef<HTMLButtonElement>(null);
  const close = closeRef ?? local;
  const state = selection && !selection.multiple
    ? { value: selection.value, onChange(value: string) { selection.onChange(value); onOpenChange(false); } }
    : selection;
  const controls = footer ?? (selection?.multiple && <SheetClose asChild><Button type="button">Done</Button></SheetClose>);
  return <Sheet open={open} onOpenChange={onOpenChange}>
    {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
    <SheetContent {...(!description && { "aria-describedby": undefined })} size={size} className={size === "panel" ? undefined : "max-w-lg"}
      onCloseAutoFocus={event => {
        // The exit animation can finish after the user has resumed editing.
        if (document.activeElement?.matches("textarea, input, [contenteditable=true]")) event.preventDefault();
      }}
      onEscapeKeyDown={onEscapeKeyDown} onOpenAutoFocus={event => { event.preventDefault(); close.current?.focus(); }}>
      <SheetHeader>
        <SheetTitle leading={leading} actions={actions} closeRef={close} closeLabel={closeLabel}>{title}</SheetTitle>
        {description && <SheetDescription className="sr-only">{description}</SheetDescription>}
        {header}
      </SheetHeader>
      <SheetBody className="px-2">
        <SelectionContext.Provider value={state}>{children}</SelectionContext.Provider>
      </SheetBody>
      {controls && <SheetFooter>{controls}</SheetFooter>}
    </SheetContent>
  </Sheet>;
}

type Results = Pick<ComponentProps<typeof ViewState>, "loaded" | "pending" | "label" | "hasRows" | "error" | "retry">
  & { emptyLabel: string };

// Keep the sheet mounted while a folder browser or a manual editor takes over.
// The caller owns matching and requests, including stale results during retries.
export function SearchPicker({ search, results, children, after, before, listLabel, ...props }: Omit<PickerProps, "header" | "onEscapeKeyDown"> & {
  search?: Omit<SearchFieldProps, "inputRef">; results: Results; listLabel: string; after?: ReactNode; before?: ReactNode;
}) {
  const { emptyLabel, ...state } = results;
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  return <Picker {...props} onEscapeKeyDown={event => {
    if (event.isComposing || event.keyCode === 229) event.preventDefault();
    else if (search?.value && document.activeElement === input.current) {
      event.preventDefault();
      search.onChange("");
    }
  }} header={search && <SearchField {...search} inputRef={input} controls={id}
    onNavigate={last => focusOption(document.getElementById(id), last)} />}>
    {before}
    {search && <ViewState compact {...state} empty={<Status className="p-2">{emptyLabel}</Status>} />}
    {search ? <OptionList label={listLabel} id={id}>{children}</OptionList> : children}
    {after}
  </Picker>;
}
