import { useState } from "react";
import { Bell } from "lucide-react";
import type { TaskState } from "@palmagent/shared";
import { useTaskOperations } from "../hooks/remote-operations";
import { pushSupported } from "../push";
import { Button, IconButton } from "./ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "./ui/popover";
import { toast } from "./ui/toaster";

export function PinkyReminder({ task, inline = false }: { task: TaskState; inline?: boolean }) {
  const { setPinkyReminder } = useTaskOperations(task.taskId);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  async function schedule(at: number | null) {
    setBusy(true);
    try {
      const registration = at && pushSupported() && Notification.permission === "granted"
        ? await navigator.serviceWorker.getRegistration() : undefined;
      const sub = await registration?.pushManager.getSubscription();
      await setPinkyReminder(at, sub?.endpoint);
      setOpen(false);
      toast({ title: at === null ? "Reminder cleared" : "Reminder set",
        description: at === null ? undefined : sub ? "In Pinky and on this device." : "In Pinky. Enable push notifications for device alerts." });
    } catch (error) {
      toast({ title: "Couldn’t update reminder", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" });
    } finally { setBusy(false); }
  }
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>{inline
      ? <Button variant="outline" size="sm">Remind me</Button>
      : <IconButton aria-label="Thread reminder"><Bell /></IconButton>}</PopoverTrigger>
    <PopoverContent align="end">
      <PopoverTitle>Thread reminder</PopoverTitle>
      {task.pinkyReminderAt && <p>{new Date(task.pinkyReminderAt).toLocaleString()}</p>}
      <Button variant="outline" disabled={busy} onClick={() => void schedule(Date.now() + 3_600_000)}>In one hour</Button>
      <Button variant="outline" disabled={busy} onClick={() => {
        const next = new Date(); next.setDate(next.getDate() + 1); void schedule(next.getTime());
      }}>Tomorrow</Button>
      {task.pinkyReminderAt && <Button variant="ghost" disabled={busy} onClick={() => void schedule(null)}>Clear reminder</Button>}
    </PopoverContent>
  </Popover>;
}
