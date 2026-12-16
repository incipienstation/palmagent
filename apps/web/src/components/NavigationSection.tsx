import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { controlSize, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export function NavigationSection({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="px-3 pt-4 group-data-app-navigation/dock:px-2 group-data-app-navigation/dock:pt-3">
    <h2 className={cn(typeStyle.caption, spacing.inset, "pb-2 text-muted-foreground")}>{title}</h2>
    {children}
  </section>;
}

export function NavigationEntry({ current, className, ...props }: ComponentProps<typeof Button> & { current: boolean }) {
  return <Button data-navigation-entry="" variant={current ? "selected" : "ghost"} aria-current={current ? "page" : undefined}
    className={cn(controlSize.button, radius.row, spacing.inset, typeStyle.detail,
      "w-full min-w-0 justify-start group-data-app-navigation/dock:h-9 group-data-app-navigation/dock:gap-2.5 group-data-app-navigation/dock:px-2.5", className)} {...props} />;
}

export function NavigationLabel({ children, detail }: { children: ReactNode; detail?: string }) {
  return <span className="flex min-w-0 flex-col text-left">
    <span className="truncate">{children}</span>
    {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
  </span>;
}

// Route portals and in-page lists own their keyboard scope. Ignore nested menu portals and IME conversion.
export function NavigationList({ onCancel, ...props }: ComponentProps<"div"> & { onCancel?: () => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="search"]');
    const target = event.target;
    if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target)) return;
    if (event.key === "Escape" && onCancel) {
      event.preventDefault();
      onCancel();
      return;
    }
    if (target !== input && !target.matches("[data-navigation-entry]")) return;
    const enter = event.key === "Enter" && target === input;
    if (!enter && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-navigation-entry]:not(:disabled)"));
    const index = rows.findIndex(row => row === target);
    const next = event.key === "ArrowUp" ? (index < 0 ? rows.length - 1 : index - 1) : index + 1;
    const row = rows[next];
    if (next === -1) input?.focus();
    row?.focus();
    if (enter) row?.click();
  };
  return <div {...props} onKeyDown={onKeyDown} />;
}
