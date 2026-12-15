import { useState } from "react";
import type { TaskState } from "@palmagent/shared";
import { useTaskOperations } from "../hooks/remote-operations";
import { DropdownMenuCheckboxItem } from "./ui/dropdown-menu";
import { toast } from "./ui/toaster";

export function PinkyCheckIns({ task }: { task: TaskState }) {
  const [busy, setBusy] = useState(false);
  const { setPinkyCheckIns } = useTaskOperations(task.taskId);
  async function change(enabled: boolean) {
    setBusy(true);
    try {
      await setPinkyCheckIns(enabled);
      toast({ title: enabled ? "Project check-ins resumed" : "Project check-ins paused" });
    } catch (e) {
      toast({ title: "Couldn’t update project check-ins", description: e instanceof Error ? e.message : "Try again.", variant: "destructive" });
    } finally { setBusy(false); }
  }
  return <DropdownMenuCheckboxItem checked={!task.pinkyCheckInsPaused} disabled={busy}
    onSelect={event => event.preventDefault()} onCheckedChange={enabled => void change(enabled)}>Project check-ins</DropdownMenuCheckboxItem>;
}
