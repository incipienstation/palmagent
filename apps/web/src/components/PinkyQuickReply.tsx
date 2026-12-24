import { PinkyDecision } from "./PinkyDecision";
import { useContext, useRef, useState } from "react";
import { isClosedTaskStatus, taskTitle, type PinkyReplyTarget } from "@palmagent/shared";
import { mutateTask, useTaskMutations } from "../task-mutations";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyMessageReminder } from "./PinkyReminder";
import { ArchiveTaskDialog } from "./ArchiveTaskDialog";
import { PinkyChatActions } from "./PinkyChatActions";
import { Button } from "./ui/button";

export function PinkyQuickReply({ messageId, target }: { messageId: string; target?: PinkyReplyTarget }) {
  const chat = useContext(PinkyChatActions);
  const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const changes = useTaskMutations();
  const korean = usePinkyLanguage() === "ko";
  if (!chat) return null;
  if (chat.decisions && messageId.startsWith("pinky-note:decision:")) {
    const id = messageId.slice("pinky-note:decision:".length);
    return <PinkyDecision key={id} controls={chat.decisions} prompt={chat.decisions.find(id)}
      choice={chat.conversation?.choices.get(id)} reply={target && chat.reply ? () => chat.reply?.(target) : undefined} />;
  }
  if (chat.insideReplies) return null;
  const suggestion = /^pinky-note:(merged|quiet|insight:[^:]+):(.+)$/.exec(messageId);
  const task = suggestion ? chat.projects?.find(t => t.taskId === suggestion[2]) : undefined;
  const canArchive = suggestion?.[1] !== "quiet" && task && !task.origin && task.status === "idle" && !task.pinnedAt && !!task.prs?.length && task.prs.every(pr => pr.status === "merged");
  const researchProject = !canArchive && suggestion?.[1] !== "merged" && task?.status === "idle" && chat.researchProject;
  const pending = task && changes.get(task.taskId)?.pending;
  const welcome = messageId === "pinky-note:welcome" && chat.research;
  const offerReminder = chat.thread && !isClosedTaskStatus(chat.thread.status) && /^pinky-note:(merged|quiet|awaiting_input|awaiting_approval|decisions|insight):/.test(messageId) ? target : undefined;
  if (!welcome && !researchProject && !canArchive && task?.status !== "archived" && !offerReminder) return null;
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    {welcome && <Button variant="outline" size="sm" onClick={() => welcome()}>{korean ? "아이디어 조사" : "Research an idea"}</Button>}
    {researchProject && task && <Button variant="outline" size="sm" onClick={() => researchProject(taskTitle(task))}>{korean ? "이 프로젝트 조사" : "Research this project"}</Button>}
    {canArchive && <Button ref={trigger} variant="outline" size="sm" disabled={pending} onClick={() => setConfirm(true)}>{korean ? "보관 전 검토" : "Review for archive"}</Button>}
    {task?.status === "archived" && <span className="text-sm text-muted-foreground">{korean ? "보관됨" : "Archived"}</span>}
    {offerReminder && chat.thread && <PinkyMessageReminder task={chat.thread} target={offerReminder} iconOnly={!!(canArchive || researchProject)} />}
    {confirm && canArchive && <ArchiveTaskDialog subject={taskTitle(task)} triggerRef={trigger} disabled={!!pending} onClose={() => setConfirm(false)}
      onArchive={() => { setConfirm(false); void mutateTask(task.taskId, { hidden: true }); }} />}
  </div>;
}
