import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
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
