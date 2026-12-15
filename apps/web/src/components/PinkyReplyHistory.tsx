import { Fragment, useEffect } from "react";
import { X } from "lucide-react";
import { isClosedTaskStatus, type PendingMessage, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import type { PinkyReplyBranch } from "../pinky-replies";
import type { TaskHistoryControls } from "../task-history-state";
import { ConversationRecord, LegacyPinkyContext } from "./EventLog";
import { ImageTaskContext, ImageWorkspaceContext } from "./ImagePreview";
import { Markdown } from "./Markdown";
import { MessageDelivery, type DeliveryControls } from "./MessageDelivery";
import { PinkyChatActions } from "./PinkyQuickReply";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyMessageReminder } from "./PinkyReminder";
import { PinkyMessage } from "./PinkyMessage";
import { UserBubble } from "./ChatMessage";
import { IconButton, Button } from "./ui/button";
import { MessageScroller, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "./ui/message-scroller";
import { PinkyTime, pinkyTimeBreak } from "./PinkyTime";

export function PinkyReplyHistory({ task, taskId, worktreePath, legacy, selected, branch, pending, delivery, history, onClose, busy }: {
  task?: TaskState; taskId: string; worktreePath?: string; legacy: boolean; selected: PinkyReplyTarget; branch?: PinkyReplyBranch;
  pending: PendingMessage[]; delivery: DeliveryControls; history: TaskHistoryControls; onClose: () => void; busy: boolean;
}) {
  const ko = usePinkyLanguage() === "ko";
  const root = branch?.root ?? selected;
  const missing = branch?.rows[0]?.key !== root.key;
  useEffect(() => {
    if (missing && history.earlier.status === "idle") history.loadEarlier();
  }, [missing, history.earlier.status, history.loadEarlier]);

  let lastTime: number | undefined;
  return <>
    <div className="flex shrink-0 items-center justify-end gap-1 px-2 pt-1">
      {task && !isClosedTaskStatus(task.status) && <PinkyMessageReminder task={task} target={selected} />}
      <IconButton aria-label={ko ? "답장 닫기" : "Close reply"} disabled={busy} onClick={onClose}><X /></IconButton>
    </div>
    <MessageScrollerProvider defaultScrollPosition="end">
      <MessageScroller className="h-auto min-h-0 shrink">
        <MessageScrollerViewport aria-label={ko ? "답장 기록" : "Reply history"} className="h-auto">
          <MessageScrollerContent className="min-h-0 gap-0 px-3 pb-2 sm:px-5">
            <LegacyPinkyContext.Provider value={legacy}><ImageTaskContext.Provider value={taskId}><ImageWorkspaceContext.Provider value={worktreePath}><PinkyChatActions.Provider value={{ insideReplies: true }}>
              {missing && <PinkyMessage self={root.role === "user"}>{root.role === "assistant" ? <Markdown>{root.text}</Markdown> : <UserBubble pinky text={root.text} />}</PinkyMessage>}
              {missing && history.earlier.status === "error" && <Button variant="ghost" onClick={history.loadEarlier}>{ko ? "이전 답장 다시 불러오기" : "Retry loading earlier replies"}</Button>}
              {branch?.rows.map(row => {
                const ts = row.item.kind === "assistant_text" ? row.item.ts : row.item.event.ts;
                const showDate = pinkyTimeBreak(ts, lastTime);
                if (ts !== undefined) lastTime = ts;
                return <Fragment key={row.key}>
                  {showDate && ts !== undefined && <PinkyTime time={ts} />}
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
