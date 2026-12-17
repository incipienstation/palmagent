import type { ComponentProps, ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useFloatingDock } from "@/hooks/useFloatingDock";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { spacing } from "../tokens/foundations";

type DockProps = Pick<ComponentProps<"div">, "role" | "aria-label" | "onKeyDown" | "children"> & {
  floating: boolean; side?: boolean; onResize?(): void;
  feedback?: ReactNode; interaction?: ReactNode; queue?: ReactNode; context?: ReactNode; reply?: ReactNode;
};

// Keep each slot stable when another appears. A reply temporarily replaces the
// queue. Context belongs next to the editor, below any outstanding question.
export function ConversationDock({ floating, side, onResize, feedback, interaction, queue, context, reply, children, ...props }: DockProps) {
  const dock = useFloatingDock(floating ? "bottom" : null, onResize);
  return <div ref={dock} {...props} className={cn("floating-dock flex-col", spacing.compact, spacing.inset,
    side ? "pt-3 pb-[calc(0.75rem+var(--safe-bottom))]" : "pt-2.5 pb-1 md:pb-[calc(0.625rem+var(--safe-bottom))]")}>
    {feedback}
    {interaction}
    {!reply && queue}
    {context}
    {reply}
    {children}
  </div>;
}

export function ContextTrigger({ children, ...props }: ComponentProps<typeof Button>) {
  return <Button type="button" variant="ghost" className="h-auto min-h-8 max-w-full justify-start rounded-2xl border-border bg-background px-2 py-0.5 shadow-xs hover:bg-muted" {...props}>
    {children}
    <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
  </Button>;
}
