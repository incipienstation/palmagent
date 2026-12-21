import type { ComponentProps, ReactNode } from "react";
import { useFloatingDock } from "@/hooks/useFloatingDock";
import { cn } from "@/lib/utils";
import { spacing, typeStyle } from "../tokens/foundations";

export function ConversationWelcome({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="my-auto flex max-w-full flex-col items-center text-center @min-[30rem]/conversation:[@container_workspace_(height>=32rem)]:mb-3">
    <h2 className={cn(typeStyle.page, "conversation-welcome text-balance text-strong")}>{title}</h2>
    {children}
  </div>;
}

type DockProps = Pick<ComponentProps<"div">, "role" | "aria-label" | "onKeyDown" | "children"> & {
  floating: boolean; side?: boolean; onResize?(): void;
  feedback?: ReactNode; interaction?: ReactNode; queue?: ReactNode; context?: ReactNode; reply?: ReactNode;
};

// Keep each slot stable when another appears. A reply temporarily replaces the
// queue. Context belongs next to the editor, below any outstanding question.
export function ConversationDock({ floating, side, onResize, feedback, interaction, queue, context, reply, children, ...props }: DockProps) {
  const dock = useFloatingDock(floating ? "bottom" : null, onResize);
  return <div ref={dock} {...props} className={cn("floating-dock pds-conversation-dock flex-col", spacing.inset,
    side ? "pt-3 pb-[calc(0.75rem+var(--safe-bottom))]" : "pt-2.5 pb-1 md:pb-[calc(0.625rem+var(--safe-bottom))]")}>
    <div className={cn("flex shrink-0 flex-col", spacing.compact)}>
      {feedback}
      {interaction}
      {!reply && queue}
      {context}
      {reply}
      {children}
    </div>
  </div>;
}
