import { createContext, useContext, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Item, type ItemProps } from "../primitives/Item";
import { Text } from "../primitives/layout";
import { radius } from "../tokens/foundations";

export type Selection =
  | { multiple?: false; value?: string; onChange(value: string): void }
  | { multiple: true; value: readonly string[]; onChange(value: string[]): void };

export const SelectionContext = createContext<Selection | undefined>(undefined);

// The composer keeps DOM focus in its textarea. Standalone lists move focus
// between enabled rows, independently of the committed selection.
export function nextOption(index: number, count: number, direction: 1 | -1) {
  return count ? (index + direction + count) % count : 0;
}

function enabled(list: HTMLElement) {
  return Array.from(list.querySelectorAll<HTMLButtonElement>('button[role="option"]:enabled'));
}

export function focusOption(list: HTMLElement | null, last = false) {
  if (!list) return;
  const rows = enabled(list);
  rows.at(last ? -1 : 0)?.focus();
}

export function OptionList({ label, children, selection, activeId, id, className }: {
  label: string; children: ReactNode; selection?: Selection; activeId?: string; id?: string; className?: string;
}) {
  const inherited = useContext(SelectionContext);
  const state = selection ?? inherited;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!activeId) return;
    const active = document.getElementById(activeId);
    if (active && ref.current?.contains(active)) active.scrollIntoView({ block: "nearest" });
  }, [activeId]);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || activeId) return;
    const rows = enabled(list);
    const entry = rows.find(row => row === document.activeElement)
      ?? rows.find(row => row.getAttribute("aria-selected") === "true") ?? rows[0];
    for (const row of rows) {
      const stop = row === entry ? 0 : -1;
      if (row.tabIndex !== stop) row.tabIndex = stop;
    }
  }, [children, activeId, state]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (activeId || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = enabled(event.currentTarget);
    const index = rows.findIndex(row => row === event.target);
    if (index < 0) return;
    const key = event.key;
    event.preventDefault();
    const next = key === "Home" ? 0 : key === "End" ? rows.length - 1 : nextOption(index, rows.length, key === "ArrowDown" ? 1 : -1);
    rows[next].focus();
  }

  return <SelectionContext.Provider value={state}>
    <div ref={ref} id={id} role="listbox" aria-label={label} aria-multiselectable={state?.multiple || undefined}
      onFocus={event => {
        const target: Element = event.target;
        if (activeId || !target.matches('[role="option"]')) return;
        for (const row of enabled(event.currentTarget)) row.tabIndex = row === target ? 0 : -1;
      }}
      onKeyDown={navigate} className={cn("min-w-0", className)}>
      {children}
    </div>
  </SelectionContext.Provider>;
}

export function OptionGroup({ label, children }: { label: string; children: ReactNode }) {
  return <div role="group" aria-label={label}>
    <Text aria-hidden variant="note" tone="muted" className="block px-(--pds-item-inset) pt-3 pb-1">{label}</Text>
    {children}
  </div>;
}

export function OptionItem({ value, selected, onSelect, disabled, suggestion, id, title, ...item }: Omit<ItemProps, "value" | "end" | "as"> & {
  value?: string; selected?: boolean; onSelect?(): void; disabled?: boolean; suggestion?: boolean; id?: string; title?: string;
}) {
  const state = useContext(SelectionContext);
  const chosen = selected ?? (value !== undefined && (state?.multiple ? state.value.includes(value) : state?.value === value));
  function choose() {
    if (onSelect) return onSelect();
    if (!state || value === undefined) return;
    if (state.multiple) state.onChange(chosen ? state.value.filter(v => v !== value) : [...state.value, value]);
    else state.onChange(value);
  }
  return <button type="button" role="option" id={id} title={title} aria-selected={chosen} disabled={disabled}
    tabIndex={-1} onMouseDown={suggestion ? event => event.preventDefault() : undefined} onClick={choose}
    className={cn(radius.row, "flex w-full min-w-0 flex-1 items-center text-sm focus-visible:inset-focus active:bg-accent disabled:opacity-50",
      chosen ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/60")}>
    <Item {...item} end={chosen && !suggestion ? <Check aria-hidden className="size-4 text-primary" /> : undefined} />
  </button>;
}
