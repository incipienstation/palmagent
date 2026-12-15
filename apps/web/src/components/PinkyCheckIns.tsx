import { useState } from "react";
import type { TaskState } from "@palmagent/shared";
import { usePinkyLanguage } from "../pinky-language";
import { useTaskOperations } from "../hooks/remote-operations";
import { DropdownMenuCheckboxItem } from "./ui/dropdown-menu";
import { toast } from "./ui/toaster";

export function PinkyCheckIns({ task }: { task: TaskState }) {
  const korean = usePinkyLanguage() === "ko";
  const [busy, setBusy] = useState(false);
  const { setPinkyCheckIns } = useTaskOperations(task.taskId);
  async function change(enabled: boolean) {
    setBusy(true);
    try {
      await setPinkyCheckIns(enabled);
      toast({ title: enabled ? (korean ? "프로젝트 소식을 다시 받아요" : "Project check-ins resumed")
        : (korean ? "프로젝트 소식을 일시 중지했어요" : "Project check-ins paused") });
    } catch (e) {
      toast({ title: korean ? "프로젝트 소식 설정을 변경하지 못했어요" : "Couldn’t update project check-ins", description: e instanceof Error ? e.message : (korean ? "다시 시도해 주세요." : "Try again."), variant: "destructive" });
    } finally { setBusy(false); }
  }
  return <DropdownMenuCheckboxItem checked={!task.pinkyCheckInsPaused} disabled={busy}
    onSelect={event => event.preventDefault()} onCheckedChange={enabled => void change(enabled)}>{korean ? "프로젝트 소식" : "Project check-ins"}</DropdownMenuCheckboxItem>;
}
