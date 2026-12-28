import { createContext, useContext, useState, type ComponentProps, type ReactNode, type RefCallback } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui/button";
import { useFloatingDock } from "@/hooks/useFloatingDock";
import type { MessageTransfer } from "@/message-retry";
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
  transfer?: MessageTransfer;
  feedback?: ReactNode; interaction?: ReactNode; queue?: ReactNode; context?: ReactNode; reply?: ReactNode;
};

// Keep cancellation reachable even when the queue is folded or replaced by a reply.
function TransferStatus({ label, percent, stopLabel, stop }: MessageTransfer) {
  return <div className="ml-auto flex min-h-9 w-fit max-w-full items-center rounded-[calc(var(--pds-touch)/2)] bg-muted pl-3 text-xs">
    {percent === undefined ? <span role="status" className="min-w-0 py-1 wrap-anywhere">{label}</span>
      : <span role="progressbar" aria-label="Uploading" aria-valuenow={percent} className="tabular-nums">{label}</span>}
    <IconButton className="-my-1" aria-label={stopLabel} title={stopLabel} onMouseDown={event => event.preventDefault()} onClick={stop}><X /></IconButton>
  </div>;
}

// Questions take priority. The usage summary and folded queue can share a
// row. A reply temporarily replaces the queue without replacing the editor.
export function ConversationDock({ floating, side, onResize, feedback, interaction, transfer, queue, context, reply, children, ...props }: DockProps) {
  const dock = useFloatingDock(floating ? "bottom" : null, onResize);
  const short = useContext(ShortConversation);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return <div ref={dock} {...props} className={cn("floating-dock pds-conversation-dock flex-col", spacing.inset,
    side ? "pt-3 pb-[calc(0.75rem+var(--safe-bottom))]" : "pt-2.5 pb-1 md:pb-[calc(0.625rem+var(--safe-bottom))]")}>
    <div className={cn("flex shrink-0 flex-col", spacing.compact)} onMouseDownCapture={event => {
      // Blurring an empty editor moves the controls above it between press
      // and release. Let the activated menu take focus after the click.
      const button = event.target instanceof Element && event.target.closest("button");
      const input = document.activeElement;
      if (event.button === 0 && button && event.currentTarget.contains(button) && !button.closest(".composer") &&
        input instanceof HTMLTextAreaElement && event.currentTarget.contains(input)) event.preventDefault();
    }}>
      {feedback}
      {interaction}
      <div className="pds-dock-tools flex min-w-0 flex-wrap items-center justify-between gap-1 empty:hidden">
        <UsageTarget value={target}>{context}</UsageTarget>
        {transfer && <TransferStatus {...transfer} />}
        <CompactQueue value={short || !!interaction || !!transfer}>{!reply && queue}</CompactQueue>
      </div>
      {reply}
      <UsageSlot value={short && !side && context ? setTarget : null}>{children}</UsageSlot>
    </div>
  </div>;
}
