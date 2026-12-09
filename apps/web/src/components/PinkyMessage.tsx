import { useContext, type ReactNode } from "react";
import { Reply } from "lucide-react";
import type { PinkyReplyTarget } from "@palmagent/shared";
import { PinkyChatActions } from "./PinkyQuickReply";
import { IconButton } from "./ui/button";
import { cn } from "../lib/utils";

export function PinkyMessage({ self, target, parent, children }: {
  self?: boolean; target?: PinkyReplyTarget; parent?: PinkyReplyTarget; children: ReactNode;
}) {
  const chat = useContext(PinkyChatActions);
  if (!chat) return children;
  return <div className={cn("group/reply mb-2 flex min-w-0 flex-col items-start", self && "items-end")}>
    {parent && <button type="button" className="flex max-w-[84%] items-center gap-1 truncate px-2 pb-1 text-xs text-muted-foreground"
      disabled={!chat.reply} aria-label={`Open quoted message: ${parent.text.slice(0, 80)}`} onClick={() => chat.reply?.(parent)}>
      <Reply className="size-3 shrink-0" /><span className="truncate">{parent.text}</span>
    </button>}
    <div className={cn("flex max-w-full min-w-0 items-end gap-1", self && "flex-row-reverse")}>
      <div className={cn("min-w-0 [&_[data-slot=message]]:mb-0 [&_[data-slot=bubble]]:max-w-full", !self && "rounded-3xl bg-muted px-4 py-2.5")}>{children}</div>
      {target && chat.reply && <IconButton aria-label={`Reply to message: ${target.text.slice(0, 80)}`} title="Reply to message"
        className="shrink-0 text-muted-foreground [@media(hover:hover)]:opacity-0 group-hover/reply:opacity-100 group-focus-within/reply:opacity-100"
        onClick={() => chat.reply?.(target)}><Reply /></IconButton>}
    </div>
  </div>;
}
