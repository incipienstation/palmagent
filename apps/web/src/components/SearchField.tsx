import { floatingField } from "@/design-system/controls";
import { Icon } from "@/design-system/primitives/layout";
import { controlSize, spacing } from "@/design-system/tokens/foundations";
import type { RefObject } from "react";
import { CircleX, Search } from "lucide-react";
import { cn } from "../lib/utils";
import { IconButton } from "./ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";

export type SearchFieldProps = {
  inputRef: RefObject<HTMLInputElement | null>;
  label: string;
  clearLabel: string;
  placeholder: string;
  value: string;
  onChange(value: string): void;
};

export function SearchField({ inputRef, label, clearLabel, placeholder, value, onChange, compact, shortcut, className, controls, onNavigate }: SearchFieldProps & {
  controls?: string; onNavigate?(last: boolean): void; compact?: boolean; shortcut?: boolean; className?: string;
}) {
  return <InputGroup className={cn(!compact && floatingField, "flex-nowrap", spacing.compact,
    compact ? cn(controlSize.large, "rounded-full border-border pr-1 pl-2.5") : "min-h-12 pr-1 pl-4", className)}
    onClick={() => inputRef.current?.focus()}>
    <InputGroupInput data-blur-on-dismiss aria-controls={controls} ref={inputRef} type="search" aria-label={label} placeholder={placeholder} value={value}
      onChange={event => onChange(event.target.value)} className={compact ? undefined : "text-base"}
      inputMode="search" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
      aria-keyshortcuts={shortcut ? "Control+k Meta+k" : undefined}
      onKeyDown={event => {
        // The sidebar handles result selection and cancellation on the surrounding list.
        if (compact || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (onNavigate && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          onNavigate(event.key === "ArrowUp");
          return;
        }
        if (event.defaultPrevented) return;
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          inputRef.current?.blur();
        }
      }} />
    <InputGroupAddon><Icon icon={Search} tone="muted" size={compact ? "inline" : "row"} /></InputGroupAddon>
    {value ? <InputGroupAddon align="inline-end">
      <IconButton size={compact ? "sm" : "lg"} aria-label={clearLabel}
        onPointerDown={event => event.preventDefault()} onClick={() => { onChange(""); inputRef.current?.focus(); }}>
        <CircleX />
      </IconButton>
    </InputGroupAddon> : shortcut && <InputGroupAddon align="inline-end" className="hidden text-xs text-muted-foreground lg:flex">
      <kbd>{/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
    </InputGroupAddon>}
  </InputGroup>;
}
