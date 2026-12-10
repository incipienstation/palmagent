import { Fragment, useEffect } from "react";
import { X } from "lucide-react";
import type { PendingMessage, PinkyReplyTarget } from "@palmagent/shared";
import type { PinkyReplyBranch } from "../pinky-replies";
import type { TaskHistoryControls } from "../task-history-state";
import { ConversationRecord, LegacyPinkyContext } from "./EventLog";
import { ImageTaskContext, ImageWorkspaceContext } from "./ImagePreview";
import { Markdown } from "./Markdown";
import { MessageDelivery, type DeliveryControls } from "./MessageDelivery";
import { PinkyChatActions } from "./PinkyQuickReply";
import { PinkyMessage } from "./PinkyMessage";
import { UserBubble } from "./ChatMessage";
import { IconButton, Button } from "./ui/button";
import { MessageScroller, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "./ui/message-scroller";

const dateTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function PinkyReplyHistory({ taskId, worktreePath, legacy, selected, branch, pending, delivery, history, onClose, busy }: {
  taskId: string; worktreePath?: string; legacy: boolean; selected: PinkyReplyTarget; branch?: PinkyReplyBranch;
  pending: PendingMessage[]; delivery: DeliveryControls; history: TaskHistoryControls; onClose: () => void; busy: boolean;
}) {
  const root = branch?.root ?? selected;
  const missing = branch?.rows[0]?.key !== root.key;
  useEffect(() => {
    if (missing && history.earlier.status === "idle") history.loadEarlier();
  }, [missing, history.earlier.status, history.loadEarlier]);

  let lastTime: number | undefined;
  return <>
    <div className="flex shrink-0 justify-end px-2 pt-1">
      <IconButton aria-label="Close reply" disabled={busy} onClick={onClose}><X /></IconButton>
    </div>
    <MessageScrollerProvider defaultScrollPosition="end">
      <MessageScroller className="h-auto min-h-0 shrink">
        <MessageScrollerViewport aria-label="Reply history" className="h-auto">
          <MessageScrollerContent className="min-h-0 gap-0 px-3 pb-2 sm:px-5">
            <LegacyPinkyContext.Provider value={legacy}><ImageTaskContext.Provider value={taskId}><ImageWorkspaceContext.Provider value={worktreePath}><PinkyChatActions.Provider value={{ insideReplies: true }}>
              {missing && <PinkyMessage self={root.role === "user"}>{root.role === "assistant" ? <Markdown>{root.text}</Markdown> : <UserBubble pinky text={root.text} />}</PinkyMessage>}
              {missing && history.earlier.status === "error" && <Button variant="ghost" onClick={history.loadEarlier}>Retry loading earlier replies</Button>}
              {branch?.rows.map(row => {
                const ts = row.item.kind === "assistant_text" ? row.item.ts : row.item.event.ts;
                const showDate = ts !== undefined && (lastTime === undefined || ts - lastTime >= 30 * 60_000 || new Date(ts).toDateString() !== new Date(lastTime).toDateString());
                if (ts !== undefined) lastTime = ts;
                return <Fragment key={row.key}>
                  {showDate && <time className="my-3 text-center text-xs text-muted-foreground" dateTime={new Date(ts).toISOString()}>{dateTime.format(ts)}</time>}
                  <ConversationRecord taskId={taskId} row={row} onImageLoad={() => {}} />
                </Fragment>;
              })}
              {pending.map(message => <div key={message.id}>
                <PinkyMessage self><UserBubble pinky {...message} /></PinkyMessage>
                <MessageDelivery {...delivery} message={message} />
              </div>)}
            </PinkyChatActions.Provider></ImageWorkspaceContext.Provider></ImageTaskContext.Provider></LegacyPinkyContext.Provider>
          </MessageScrollerContent>
        </MessageScrollerViewport>
      </MessageScroller>
    </MessageScrollerProvider>
  </>;
}
