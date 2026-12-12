import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export function NavigationSection({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="px-3 pt-4">
    <h2 className="px-3 pb-2 text-xs font-medium text-muted-foreground">{title}</h2>
    {children}
  </section>;
}

export function NavigationEntry({ current, className, ...props }: ComponentProps<typeof Button> & { current: boolean }) {
  return <Button variant={current ? "selected" : "ghost"} aria-current={current ? "page" : undefined}
    className={cn("h-11 w-full min-w-0 justify-start rounded-xl px-3 text-sm font-normal", className)} {...props} />;
}
