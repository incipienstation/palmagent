import { OpenOverlayItem } from "@/shared/ui/patterns/ActionMenu";
import { usePinkyLanguage } from "@/pinky-language";
import { ArchiveTaskDialog } from "@/components/ArchiveTaskDialog";
import { useTaskMutations } from "@/task-mutations";
import { useState } from "react";
import { isPinkyThreadId, usesTemporaryCodexThread, type TaskState } from "@palmagent/shared";
import { Archive, Minimize2, ListTree, Info, SquarePen, Trash2, Terminal, MessageCircle } from "lucide-react";
import { ConfirmDialog } from "@/shared/ui/patterns/ConfirmDialog";
import { DropdownMenuItem } from "@/shared/ui/dropdown-menu";
import { SessionActionsMenu } from "@/components/SessionActionsMenu";

// Destructive lifecycle actions stay in the overflow menu; Stop stays beside the current input.
export function TaskActionsMenu({
  task,
  archiveSubject,
  busy,
  canCancel,
  canArchive,
  triggerRef,
  onNewTask,
  onDetails,
  onRecords,
  onCancel,
  onArchive,
  onTerminal,
  onCompact,
  compactReason,
  onSideChat,
  sideChatActive,
  sideChatUnread,
}: {
  task: TaskState;
  archiveSubject(task: TaskState): string;
  busy: boolean;
  canCancel: boolean;
  canArchive: boolean;
  triggerRef: { current: HTMLButtonElement | null };
  onNewTask?: () => void;
  onDetails: () => void;
  onRecords: () => void;
  onCancel: () => void;
  onArchive: () => void;
  onTerminal: () => void;
  onCompact: () => void;
  compactReason?: string;
  onSideChat: () => void;
  sideChatActive: boolean;
  sideChatUnread: boolean;
}) {
  const ko = usePinkyLanguage() === "ko";
  const mutationPending = useTaskMutations().get(task.taskId)?.pending;
  const [confirm, setConfirm] = useState<"cancel" | "archive" | null>(null);

  return (
    <>
      <SessionActionsMenu task={task} label={task.origin === "pinky" ? (ko ? "대화 관리" : "Manage conversation") : undefined} renameDisabled={busy} triggerRef={triggerRef} notification={sideChatUnread ? "Side chat has a new reply" : undefined} lifecycle={<>
        <OpenOverlayItem disabled={busy || !canArchive || mutationPending} onOpen={() => setConfirm("archive")}>
          <Archive />{ko ? "보관" : "Archive"}
        </OpenOverlayItem>
        <OpenOverlayItem variant="destructive" disabled={busy || !canCancel || mutationPending} onOpen={() => setConfirm("cancel")}>
          <Trash2 />{ko ? "취소…" : "Cancel…"}
        </OpenOverlayItem>
      </>}>
        {onNewTask && <DropdownMenuItem className="min-[22rem]:hidden" onSelect={onNewTask}><SquarePen />New task</DropdownMenuItem>}
        {task.origin !== "pinky" && task.agent === "codex" && <OpenOverlayItem disabled={!task.sessionId || ["archived", "cancelled"].includes(task.status)} onOpen={onSideChat}>
          <MessageCircle /><span>{sideChatActive ? "Resume side chat" : "Side chat"}</span>
          {sideChatUnread && <span className="ml-auto text-xs text-muted-foreground">New reply</span>}
        </OpenOverlayItem>}
        {!usesTemporaryCodexThread(task) && <DropdownMenuItem disabled={!!compactReason} onSelect={onCompact}>
          <Minimize2 />
          <span className="flex min-w-0 flex-col">
            <span>{ko ? "컨텍스트 압축" : "Compact context"}</span>
            {compactReason && <span className="max-w-56 whitespace-normal text-xs text-muted-foreground">{compactReason}</span>}
          </span>
        </DropdownMenuItem>}
        {!isPinkyThreadId(task.taskId) && <OpenOverlayItem disabled={busy} onOpen={onTerminal}><Terminal />{ko ? "터미널 열기" : "Open terminal"}</OpenOverlayItem>}
        <OpenOverlayItem onOpen={onRecords}><ListTree />{ko ? "실행 기록" : "Execution records"}</OpenOverlayItem>
        <OpenOverlayItem onOpen={onDetails}><Info />{ko ? "세션 정보" : "Session details"}</OpenOverlayItem>
      </SessionActionsMenu>

      <ConfirmDialog open={confirm === "cancel"} onOpenChange={(o) => !o && setConfirm(null)}
        returnFocus={triggerRef}
        title="Cancel this task?"
        description={<>This kills the running turn. Its worktree is removed after any open terminals close. The work in progress
              cannot be resumed. This can't be undone.</>}
        cancel="Keep" confirm="Cancel task"
        destructive onConfirm={onCancel} />

      {confirm === "archive" && <ArchiveTaskDialog subject={archiveSubject(task)} triggerRef={triggerRef} disabled={busy || !canArchive || !!mutationPending}
        onArchive={onArchive} onClose={() => setConfirm(null)} />}
    </>
  );
}
