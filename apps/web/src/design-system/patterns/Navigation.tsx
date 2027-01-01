import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { Item, type ItemProps } from "@/design-system/primitives/Item";
import { Text } from "@/design-system/primitives/layout";
import { type Density, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function NavigationSection({ title, accessibleName = title, children }: { title: string; accessibleName?: string; children: ReactNode }) {
  return <section aria-label={accessibleName} className="px-3 pt-4 group-data-app-navigation/dock:px-2 group-data-app-navigation/dock:pt-3">
    <Text asChild variant="caption" tone="muted" weight="semibold" className="wrap-anywhere px-(--pds-item-inset) pb-1.5"><h2>{title}</h2></Text>
    {children}
  </section>;
}

type EntryProps = Omit<ComponentProps<typeof Button>, "variant" | "size" | "asChild"> &
  Pick<ItemProps, "start" | "description" | "end" | "labelLines"> & { current: boolean };

export function NavigationEntry({ current, start, description, end, labelLines, children, className, ...props }: EntryProps) {
  return <Button data-navigation-entry="" type="button" size="item"
    variant={current ? "selected" : "ghost"} aria-current={current ? "page" : undefined}
    className={cn(typeStyle.detail, current && "font-semibold", className)} {...props}>
    <Item start={start} label={children} description={description} end={end} labelLines={labelLines ?? (current ? 2 : 1)} descriptionLines={1} />
  </Button>;
}

export function navigationEntries(list: HTMLElement) {
  return Array.from(list.querySelectorAll<HTMLButtonElement>("[data-navigation-entry]:not(:disabled)"))
    .filter(row => row.getClientRects().length > 0);
}

// Route portals and in-page lists own their keyboard scope. Ignore nested menu portals and IME conversion.
export function NavigationList({ onCancel, openOnRight, wrapDown, density, ...props }: ComponentProps<"div"> & {
  density?: Density; onCancel?: () => void; openOnRight?: boolean; wrapDown?: boolean;
}) {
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
    if (openOnRight && target !== input && event.key === "ArrowRight") {
      event.preventDefault();
      if (!event.repeat) target.click();
      return;
    }
    const enter = event.key === "Enter" && target === input;
    // Home and End still edit the search field. On an entry they jump to
    // the boundaries of the loaded list without changing the active session.
    const boundary = target !== input && (event.key === "Home" || event.key === "End");
    if (!enter && !boundary && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = navigationEntries(event.currentTarget);
    if (boundary) {
      rows.at(event.key === "Home" ? 0 : -1)?.focus();
      return;
    }
    const index = rows.findIndex(row => row === target);
    const next = event.key === "ArrowUp" ? (index < 0 ? rows.length - 1 : index - 1) : index + 1;
    const row = rows[wrapDown && next === rows.length ? 0 : next];
    if (next === -1) input?.focus();
    row?.focus();
    if (enter) row?.click();
  };
  return <div data-pds-density={density} {...props} onKeyDown={onKeyDown} />;
}
