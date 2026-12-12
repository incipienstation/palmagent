import type { RefObject } from "react";
import { CircleX, Search } from "lucide-react";
import { useKeyboardDismiss } from "../hooks/useKeyboardDismiss";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";

export type SearchFieldProps = {
  inputRef: RefObject<HTMLInputElement | null>;
  label: string;
  clearLabel: string;
  placeholder: string;
  value: string;
  onChange(value: string): void;
};

export function SearchField({ inputRef, label, clearLabel, placeholder, value, onChange, compact, shortcut, className }: SearchFieldProps & {
  compact?: boolean; shortcut?: boolean; className?: string;
}) {
  useKeyboardDismiss(inputRef);
  return <InputGroup className={cn("flex-nowrap gap-2", compact ? "rounded-xl pr-2 pl-2.5" : "h-12 rounded-full pr-1 pl-4", className)}
    onClick={() => inputRef.current?.focus()}>
    <InputGroupInput ref={inputRef} type="search" aria-label={label} placeholder={placeholder} value={value}
      onChange={event => onChange(event.target.value)} className={compact ? "h-9 text-sm" : undefined}
      inputMode="search" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
      aria-keyshortcuts={shortcut ? "Control+k Meta+k" : undefined}
      onKeyDown={event => {
        // The sidebar handles result selection and cancellation on the surrounding list.
        if (compact || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          inputRef.current?.blur();
        }
      }} />
    <InputGroupAddon className="text-muted-foreground"><Search aria-hidden="true" className={compact ? "size-4" : "size-5"} /></InputGroupAddon>
    {value ? <InputGroupAddon align="inline-end">
      <Button type="button" variant="ghost" size={compact ? "icon-sm" : "icon-lg"} aria-label={clearLabel}
        onPointerDown={event => event.preventDefault()} onClick={() => { onChange(""); inputRef.current?.focus(); }}>
        <CircleX />
      </Button>
    </InputGroupAddon> : shortcut && <InputGroupAddon align="inline-end" className="hidden text-xs text-muted-foreground lg:flex">
      <kbd>{/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
    </InputGroupAddon>}
  </InputGroup>;
}
