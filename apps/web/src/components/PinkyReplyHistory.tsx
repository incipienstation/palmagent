import { OverlayHeader } from "@/design-system/patterns/OverlayHeader";
import { Fragment, useEffect } from "react";
import { Reply, X } from "lucide-react";
import { isClosedTaskStatus, type PendingMessage, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import type { ActivityControls } from "./PinkyActivity";
import type { pinkyConversation, PinkyReplyBranch } from "../pinky-replies";
import type { TaskHistoryControls } from "../task-history-state";
import { ConversationRecord, LegacyPinkyContext } from "./EventLog";
import { ImageTaskContext, ImageWorkspaceContext } from "./ImagePreview";
import { Markdown } from "./Markdown";
import { MessageDelivery, type DeliveryControls } from "@/design-system/product/MessageQueue";
import { PinkyChatActions, type ChoosePinkyOption } from "./PinkyChatActions";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyMessageReminder } from "./PinkyReminder";
import { PinkyMessage } from "./PinkyMessage";
import { UserBubble } from "./ChatMessage";
import { DialogTitle } from "./ui/dialog";
import { IconButton, Button } from "./ui/button";
import { MessageScroller, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "./ui/message-scroller";
import { PinkyTime, pinkyTimeBreak } from "./PinkyTime";

export function PinkyReplyPreview({ target, task, busy, onClose }: {
  target: PinkyReplyTarget; task?: TaskState; busy: boolean; onClose: () => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  return <div className="flex min-w-0 items-center gap-1 rounded-2xl bg-muted py-1 pr-1 pl-3">
    <Reply className="mr-1 size-4 shrink-0 text-primary" aria-hidden />
    <div role="status" className="min-w-0 flex-1 border-l-2 border-primary pl-2 text-sm">
      <div className="text-xs font-medium text-primary">{target.role === "assistant" ? "Pinky" : ko ? "나" : "You"}</div>
      <p className="truncate">{target.text.split("\n", 1)[0]}</p>
    </div>
    {task && !isClosedTaskStatus(task.status) && <PinkyMessageReminder task={task} target={target} iconOnly />}
    <IconButton aria-label={ko ? "답장 취소" : "Cancel reply"} disabled={busy} onClick={onClose}><X /></IconButton>
  </div>;
}

export function PinkyReplyHistory({ task, taskId, worktreePath, legacy, selected, branch, choose, decisions, conversation, pending, delivery, history, onClose }: {
  task?: TaskState; taskId: string; worktreePath?: string; legacy: boolean; selected: PinkyReplyTarget; branch?: PinkyReplyBranch;
  choose?: ChoosePinkyOption; decisions: ActivityControls; conversation?: ReturnType<typeof pinkyConversation>;
  pending: PendingMessage[]; delivery: DeliveryControls; history: TaskHistoryControls; onClose: () => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const root = branch?.root ?? selected;
  const missing = branch?.rows[0]?.key !== root.key;
  useEffect(() => {
    if (missing && history.earlier.status === "idle") history.loadEarlier();
  }, [missing, history.earlier.status, history.loadEarlier]);

  let lastTime: number | undefined;
  return <>
    <OverlayHeader className="px-2 pt-1"
      title={<DialogTitle className="pl-2">{ko ? "답장 기록" : "Reply history"}</DialogTitle>}
      actions={task && !isClosedTaskStatus(task.status) && <PinkyMessageReminder task={task} target={selected} />}
      close={<IconButton aria-label={ko ? "답장 기록 닫기" : "Close reply history"} onClick={onClose}><X /></IconButton>}
    />
    <MessageScrollerProvider defaultScrollPosition="end">
      <MessageScroller className="h-auto min-h-0 shrink">
        <MessageScrollerViewport className="h-auto">
          <MessageScrollerContent className="min-h-0 gap-0 px-3 pb-2 sm:px-5">
            <LegacyPinkyContext.Provider value={legacy}><ImageTaskContext.Provider value={taskId}><ImageWorkspaceContext.Provider value={worktreePath}><PinkyChatActions.Provider value={{ insideReplies: true, choose, decisions, conversation }}>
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
