import { useRef, useState, type RefObject } from "react";
import { Bell, ChevronRight, Plus } from "lucide-react";
import { isClosedTaskStatus, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import { useTaskOperations } from "../hooks/remote-operations";
import { pinkyPushEndpoint } from "../push";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";
import { toast } from "./ui/toaster";

type Subject = { replyTo?: PinkyReplyTarget; text?: string };
const roomSubject: Subject = {};
const dueLabel = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function upcoming(task: TaskState): NonNullable<TaskState["pinkyReminders"]> {
  return task.pinkyReminders ?? (task.pinkyReminderAt ? [{ at: task.pinkyReminderAt, replyTo: undefined }] : []);
}

function ReminderEditor({ task, subject, close }: { task: TaskState; subject: Subject; close(): void }) {
  const { setPinkyReminder } = useTaskOperations(task.taskId);
  const current = upcoming(task).find(item => item.replyTo?.key === subject.replyTo?.key);
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(at: number | null) {
    if (saving) return;
    if (at !== null && (!Number.isFinite(at) || at <= Date.now())) {
      setError("Choose a future date and time."); return;
    }
    setSaving(true);
    setError("");
    try {
      const endpoint = at ? await pinkyPushEndpoint() : undefined;
      await setPinkyReminder(at, endpoint, subject.replyTo?.key);
      toast({ title: at === null ? "Reminder cleared" : "Reminder set",
        description: at === null ? undefined : dueLabel(at) + (endpoint ? " · Chat and device" : " · In this chat") });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t update the reminder. Try again.");
    } finally { setSaving(false); }
  }
  function tomorrow() {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    next.setHours(9, 0, 0, 0);
    void save(next.getTime());
  }
  return <>
    <SheetHeader><SheetTitle>{subject.replyTo ? "Message reminder" : "Chat reminder"}</SheetTitle>
      <SheetDescription className="line-clamp-2">{current?.text ?? subject.text ?? subject.replyTo?.text ?? "Pinky will remind you in this conversation."}</SheetDescription>
    </SheetHeader>
    <SheetBody className="flex flex-col gap-3">
      {current && <p className="text-sm text-muted-foreground">Scheduled for {dueLabel(current.at)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={saving} onClick={() => void save(Date.now() + 3_600_000)}>In one hour</Button>
        <Button variant="outline" disabled={saving} onClick={tomorrow}>Tomorrow at 9 AM</Button>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void save(new Date(date).getTime()); }}>
        <label className="flex min-w-0 flex-1 basis-44 flex-col gap-1 text-sm">Date and time
          <Input type="datetime-local" required value={date} onChange={event => { setDate(event.target.value); setError(""); }} />
        </label>
        <Button type="submit" disabled={saving || !date}>Set reminder</Button>
      </form>
      {current && <Button className="self-start" variant="ghost" disabled={saving} onClick={() => void save(null)}>Clear reminder</Button>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </SheetBody>
  </>;
}

export function PinkyMessageReminder({ task, target, iconOnly = false }: {
  task: TaskState; target: PinkyReplyTarget; iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <Button ref={trigger} variant="ghost" size={iconOnly ? "icon" : "sm"} className="text-muted-foreground" aria-label="Remind me" title="Remind me" onClick={() => setOpen(true)}>
      <Bell aria-hidden />{!iconOnly && "Remind me"}
    </Button>
    {open && <Sheet open onOpenChange={setOpen}>
      <SheetContent onCloseAutoFocus={e => { e.preventDefault(); trigger.current?.focus(); }}>
        <ReminderEditor task={task} subject={{ replyTo: target }} close={() => setOpen(false)} />
      </SheetContent>
    </Sheet>}
  </>;
}

export function PinkyReminder({ task, open, onOpenChange, trigger }: {
  task: TaskState; open: boolean; onOpenChange(open: boolean): void; trigger: RefObject<HTMLButtonElement | null>;
}) {
  const [subject, setSubject] = useState<Subject | null>(null);
  const reminders = upcoming(task);
  const close = () => { onOpenChange(false); setSubject(null); };
  return <Sheet open={open} onOpenChange={next => { if (next) onOpenChange(true); else close(); }}>
    <SheetContent onCloseAutoFocus={e => { e.preventDefault(); trigger.current?.focus(); }}>
      {subject ? <ReminderEditor task={task} subject={subject} close={close} /> : <>
        <SheetHeader><SheetTitle>Reminders</SheetTitle>
          {!isClosedTaskStatus(task.status) && <SheetDescription>In chat, type <code>/remind 30m Review the draft</code> to schedule a reminder.</SheetDescription>}
        </SheetHeader>
        <SheetBody className="flex flex-col gap-2">
          {reminders.length === 0 && <p className="text-sm text-muted-foreground">No upcoming reminders in this chat.</p>}
          {reminders.map(item => <button key={item.replyTo?.key ?? "chat"} type="button" disabled={isClosedTaskStatus(task.status)} onClick={() => setSubject(item)}
            className="flex min-h-12 w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-ring">
            <span className="flex min-w-0 flex-1 flex-col"><span className="line-clamp-2">{item.text ?? item.replyTo?.text ?? "This chat"}</span>
              <time className="text-xs text-muted-foreground" dateTime={new Date(item.at).toISOString()}>{dueLabel(item.at)}</time></span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </button>)}
          {!isClosedTaskStatus(task.status) && !reminders.some(item => !item.replyTo) && <Button variant="outline" className="self-start" onClick={() => setSubject(roomSubject)}>
            <Plus />Add chat reminder
          </Button>}
        </SheetBody>
      </>}
    </SheetContent>
  </Sheet>;
}
