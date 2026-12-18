import { usePinkyLanguage } from "../pinky-language";
import type { RefObject } from "react";
import { ConfirmDialog } from "@/design-system/patterns/ConfirmDialog";

export function ArchiveTaskDialog({ triggerRef, disabled, onArchive, onClose, subject }: {
  triggerRef: RefObject<HTMLButtonElement | null>;
  disabled: boolean;
  subject?: string;
  onArchive: () => void;
  onClose: () => void;
}) {
  const korean = usePinkyLanguage() === "ko";
  return (
    <ConfirmDialog open onOpenChange={open => { if (!open) onClose(); }}
      returnFocus={triggerRef}
      title={korean ? (subject ? `‘${subject}’ 작업을 보관할까요?` : "이 작업을 보관할까요?") : (subject ? `Archive “${subject}”?` : "Archive this task?")}
      description={korean ? "보관하면 작업이 받은 편지함에서 사라지고 Git 워크트리가 삭제돼요. 이후 이 작업에 메시지를 보낼 수 없어요."
        : "Archiving removes the task from your inbox and deletes its git worktree. You won't be able to send further turns."}
      cancel={korean ? "유지" : "Keep"} confirm={korean ? "작업 보관" : "Archive task"}
      destructive disabled={disabled} onConfirm={onArchive} />
  );
}
