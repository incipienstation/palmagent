import { createContext, useContext, useState, type ComponentProps, type ReactNode, type RefCallback } from "react";
import { useFloatingDock } from "@/hooks/useFloatingDock";
import { cn } from "@/lib/utils";
import { spacing, typeStyle } from "../tokens/foundations";

export function ConversationWelcome({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="my-auto flex max-w-full flex-col items-center text-center @min-[30rem]/conversation:[@container_workspace_(height>=32rem)]:mb-3">
    <h2 className={cn(typeStyle.page, "conversation-welcome text-balance text-strong")}>{title}</h2>
    {children}
  </div>;
}

// Coordinate the shelf and the toolbar without remounting the sheet,
// the account query, the queue or the editor.
export const ShortConversation = createContext(false);
export const UsageSlot = createContext<RefCallback<HTMLDivElement> | null>(null);
export const UsageTarget = createContext<HTMLDivElement | null>(null);
export const CompactQueue = createContext(false);

type DockProps = Pick<ComponentProps<"div">, "role" | "aria-label" | "onKeyDown" | "children"> & {
  floating: boolean; side?: boolean; onResize?(): void;
  feedback?: ReactNode; interaction?: ReactNode; queue?: ReactNode; context?: ReactNode; reply?: ReactNode;
};

// Questions take priority. The usage summary and folded queue can share a
// row. A reply temporarily replaces the queue without replacing the editor.
export function ConversationDock({ floating, side, onResize, feedback, interaction, queue, context, reply, children, ...props }: DockProps) {
  const dock = useFloatingDock(floating ? "bottom" : null, onResize);
  const short = useContext(ShortConversation);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return <div ref={dock} {...props} className={cn("floating-dock pds-conversation-dock flex-col", spacing.inset,
    side ? "pt-3 pb-[calc(0.75rem+var(--safe-bottom))]" : "pt-2.5 pb-1 md:pb-[calc(0.625rem+var(--safe-bottom))]")}>
    <div className={cn("flex shrink-0 flex-col", spacing.compact)}>
      {feedback}
      {interaction}
      <div className="pds-dock-tools flex min-w-0 flex-wrap items-center justify-between gap-1 empty:hidden">
        <UsageTarget value={target}>{context}</UsageTarget>
        <CompactQueue value={short || !!interaction}>{!reply && queue}</CompactQueue>
      </div>
      {reply}
      <UsageSlot value={short && !side && context ? setTarget : null}>{children}</UsageSlot>
    </div>
  </div>;
}
