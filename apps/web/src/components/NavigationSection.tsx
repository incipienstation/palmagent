import type { ComponentProps, ReactNode, RefObject } from "react";
import { cn } from "@/lib/utils";
import { Search, X } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { Button } from "./ui/button";

export function NavigationSection({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="px-3 pt-4 group-data-app-navigation/dock:px-2 group-data-app-navigation/dock:pt-3">
    <h2 className="px-3 pb-2 text-xs font-medium text-muted-foreground">{title}</h2>
    {children}
  </section>;
}

export function NavigationEntry({ current, className, ...props }: ComponentProps<typeof Button> & { current: boolean }) {
  return <Button data-navigation-entry="" variant={current ? "selected" : "ghost"} aria-current={current ? "page" : undefined}
    className={cn("h-11 w-full min-w-0 justify-start rounded-xl px-3 text-sm font-normal group-data-app-navigation/dock:h-9 group-data-app-navigation/dock:gap-2.5 group-data-app-navigation/dock:px-2.5", className)} {...props} />;
}

export function NavigationLabel({ children, detail }: { children: ReactNode; detail?: string }) {
  return <span className="flex min-w-0 flex-col text-left">
    <span className="truncate">{children}</span>
    {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
  </span>;
}

export function NavigationSearch({ input, label, placeholder, clearLabel, query, onChange, shortcut }: {
  input: RefObject<HTMLInputElement | null>; label: string; placeholder: string; clearLabel: string;
  query: string; onChange(value: string): void; shortcut?: boolean;
}) {
  return <InputGroup className="mx-3 mb-1 shrink-0 flex-nowrap gap-2 rounded-xl pr-2 pl-2.5">
    <InputGroupInput ref={input} type="search" aria-label={label} placeholder={placeholder}
      value={query} onChange={event => onChange(event.target.value)} className="h-9 text-sm" spellCheck={false}
      aria-keyshortcuts={shortcut ? "Control+k Meta+k" : undefined} />
    <InputGroupAddon className="text-muted-foreground"><Search className="size-4" /></InputGroupAddon>
    {(query || shortcut) && <InputGroupAddon align="inline-end">
      {query ? <Button variant="ghost" size="icon-sm" aria-label={clearLabel}
        onClick={() => { onChange(""); input.current?.focus(); }}><X /></Button>
        : <kbd className="hidden text-xs text-muted-foreground lg:block">{/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>}
    </InputGroupAddon>}
  </InputGroup>;
}
