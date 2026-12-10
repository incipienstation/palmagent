import { createContext, useContext, useRef, useState } from "react";
import { isClosedTaskStatus, taskTitle, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import { mutateTask, useTaskMutations } from "../task-mutations";
import { PinkyReminder } from "./PinkyReminder";
import { ArchiveTaskDialog } from "./ArchiveTaskDialog";
import type { PinkyReplyBranch } from "../pinky-replies";
import { Button } from "./ui/button";

export const PinkyChatActions = createContext<{
  insideReplies?: boolean;
  branches?: Map<number, PinkyReplyBranch>;
  openReplies?: (target: PinkyReplyTarget) => void;
  thread?: TaskState;
  projects?: TaskState[];
  reply?: (target: PinkyReplyTarget) => void;
  research?: () => void;
} | undefined>(undefined);

export function PinkyQuickReply({ messageId }: { messageId: string }) {
  const chat = useContext(PinkyChatActions);
  const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const changes = useTaskMutations();
  if (!chat || chat.insideReplies) return null;
  const prefix = "pinky-note:merged:";
  const task = messageId.startsWith(prefix) ? chat.projects?.find(t => t.taskId === messageId.slice(prefix.length)) : undefined;
  const canArchive = task && !task.origin && task.status === "idle" && !task.pinnedAt && !!task.prs?.length && task.prs.every(pr => pr.status === "merged");
  const pending = task && changes.get(task.taskId)?.pending;
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    {messageId === "pinky-note:welcome" && chat.research && <Button variant="outline" size="sm" onClick={chat.research}>Research an idea</Button>}
    {canArchive && <Button ref={trigger} variant="outline" size="sm" disabled={pending} onClick={() => setConfirm(true)}>Review for archive</Button>}
    {task?.status === "archived" && <span className="text-sm text-muted-foreground">Archived</span>}
    {chat.thread && !isClosedTaskStatus(chat.thread.status) && <PinkyReminder task={chat.thread} inline />}
    {confirm && canArchive && <ArchiveTaskDialog subject={taskTitle(task)} triggerRef={trigger} disabled={!!pending} onClose={() => setConfirm(false)}
      onArchive={() => { setConfirm(false); void mutateTask(task.taskId, { hidden: true }); }} />}
  </div>;
}
