import { FormOverlay } from "@/shared/ui/patterns/FormOverlay";
import { DetailRows } from "@/shared/ui/patterns/Detail";
import { Status } from "@/shared/ui/patterns/Feedback";
import { Item } from "@/shared/ui/primitives/Item";
import { Icon } from "@/shared/ui/primitives/layout";
import { useRef, useState, type RefObject } from "react";
import { Bell, ChevronRight, Plus } from "lucide-react";
import { isClosedTaskStatus, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import { useTaskOperations } from "@/hooks/remote-operations";
import { usePinkyLanguage } from "@/pinky-language";
import { pinkyPushEndpoint } from "@/push";
import { Button, IconButton } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { toast } from "@/shared/ui/toaster";

type Subject = { replyTo?: PinkyReplyTarget; text?: string };
const roomSubject: Subject = {};
const labels = {
  en: {
    future: "Choose a future date and time.",
    cleared: "Reminder cleared",
    set: "Reminder set",
    chatDevice: "Chat and device",
    chatOnly: "In this chat",
    updateError: "Couldn’t update the reminder. Try again.",
    messageTitle: "Message reminder",
    chatTitle: "Chat reminder",
    description: "Pinky will remind you in this conversation.",
    oneHour: "In one hour",
    tomorrow: "Tomorrow at 9 AM",
    dateTime: "Date and time",
    setAction: "Set reminder",
    clearAction: "Clear reminder",
    remindMe: "Remind me",
    title: "Reminders",
    empty: "No upcoming reminders in this chat.",
    thisChat: "This chat",
    add: "Add chat reminder",
  },
  ko: {
    future: "현재보다 늦은 시간을 선택해 주세요.",
    cleared: "리마인더를 취소했어요",
    set: "리마인더를 예약했어요",
    chatDevice: "채팅 및 기기 알림",
    chatOnly: "이 대화에서 알림",
    updateError: "리마인더를 변경하지 못했어요. 다시 시도해 주세요.",
    messageTitle: "메시지 리마인더",
    chatTitle: "대화 리마인더",
    description: "예약한 시간에 Pinky가 이 대화에서 알려드려요.",
    oneHour: "1시간 후",
    tomorrow: "내일 오전 9시",
    dateTime: "날짜와 시간",
    setAction: "예약하기",
    clearAction: "예약 취소",
    remindMe: "나중에 알림",
    title: "리마인더",
    empty: "이 대화에 예약된 리마인더가 없어요.",
    thisChat: "이 대화",
    add: "대화 리마인더 추가",
  },
};

const dueLabel = (at: number, language: keyof typeof labels) => new Date(at).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });

function upcoming(task: TaskState): NonNullable<TaskState["pinkyReminders"]> {
  return task.pinkyReminders ?? (task.pinkyReminderAt ? [{ at: task.pinkyReminderAt, replyTo: undefined }] : []);
}

function ReminderEditor({ task, subject, close }: { task: TaskState; subject: Subject; close(): void }) {
  const language = usePinkyLanguage();
  const t = labels[language];
  const { setPinkyReminder } = useTaskOperations(task.taskId);
  const current = upcoming(task).find(item => item.replyTo?.key === subject.replyTo?.key);
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(at: number | null) {
    if (saving) return;
    if (at !== null && (!Number.isFinite(at) || at <= Date.now())) {
      setError(t.future); return;
    }
    setSaving(true);
    setError("");
    try {
      const endpoint = at ? await pinkyPushEndpoint() : undefined;
      await setPinkyReminder(at, endpoint, subject.replyTo?.key);
      toast({ title: at === null ? t.cleared : t.set,
        description: at === null ? undefined : dueLabel(at, language) + " · " + (endpoint ? t.chatDevice : t.chatOnly) });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.updateError);
    } finally { setSaving(false); }
  }
  function tomorrow() {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    next.setHours(9, 0, 0, 0);
    void save(next.getTime());
  }
  return <FormOverlay title={subject.replyTo ? t.messageTitle : t.chatTitle}
    description={<span className="line-clamp-2">{current?.text ?? subject.text ?? subject.replyTo?.text ?? t.description}</span>}
    action={t.setAction} busy={saving} disabled={!date} error={error}
    onSubmit={() => void save(new Date(date).getTime())}>
    {current && <p className="text-sm text-muted-foreground">{language === "ko" ? "예약 시간" : "Scheduled for"} {dueLabel(current.at, language)}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={saving} onClick={() => void save(Date.now() + 3_600_000)}>{t.oneHour}</Button>
      <Button type="button" variant="outline" disabled={saving} onClick={tomorrow}>{t.tomorrow}</Button>
    </div>
    <label className="flex min-w-0 flex-col gap-1 text-sm">{t.dateTime}
      <Input type="datetime-local" required disabled={saving} value={date} onChange={event => { setDate(event.target.value); setError(""); }} />
    </label>
    {current && <Button type="button" className="self-start" variant="ghost" disabled={saving} onClick={() => void save(null)}>{t.clearAction}</Button>}
  </FormOverlay>;
}

export function PinkyReminderMenuItem({ onClick }: { onClick(): void }) {
  const t = labels[usePinkyLanguage()];
  return <Button variant="ghost" size="navigation" onClick={onClick}><Bell />{t.remindMe}</Button>;
}

export function PinkyMessageReminder({ task, target, iconOnly = false }: {
  task: TaskState; target: PinkyReplyTarget; iconOnly?: boolean;
}) {
  const t = labels[usePinkyLanguage()];
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const action = { ref: trigger, className: "text-muted-foreground", title: t.remindMe, onClick: () => setOpen(true) };
  return <>
    {iconOnly ? <IconButton {...action} size="default" aria-label={t.remindMe}><Bell /></IconButton> :
      <Button {...action} type="button" variant="ghost" size="sm"><Bell aria-hidden />{t.remindMe}</Button>}
    {open && <PinkyMessageReminderSheet task={task} target={target} trigger={trigger} close={() => setOpen(false)} />}
  </>;
}

export function PinkyMessageReminderSheet({ task, target, trigger, close }: {
  task: TaskState; target: PinkyReplyTarget; trigger: RefObject<HTMLButtonElement | null>; close(): void;
}) {
  return <Sheet open onOpenChange={open => { if (!open) close(); }}>
    <SheetContent returnFocus={trigger}>
      <ReminderEditor task={task} subject={{ replyTo: target }} close={close} />
    </SheetContent>
  </Sheet>;
}

export function PinkyReminder({ task, open, onOpenChange, trigger }: {
  task: TaskState; open: boolean; onOpenChange(open: boolean): void; trigger: RefObject<HTMLButtonElement | null>;
}) {
  const language = usePinkyLanguage();
  const t = labels[language];
  const [subject, setSubject] = useState<Subject | null>(null);
  const reminders = upcoming(task);
  const close = () => { onOpenChange(false); setSubject(null); };
  return <Sheet open={open} onOpenChange={next => { if (next) onOpenChange(true); else close(); }}>
    <SheetContent returnFocus={trigger}>
      {subject ? <ReminderEditor task={task} subject={subject} close={close} /> : <>
        <SheetHeader><SheetTitle closeLabel={language === "ko" ? "닫기" : "Close"}>{t.title}</SheetTitle>
          {!isClosedTaskStatus(task.status) && <SheetDescription>{language === "ko" ? <>채팅에 <code>/리마인드 30분 후 초안 확인</code>처럼 입력해 예약할 수 있어요.</> : <>In chat, type <code>/remind 30m Review the draft</code> to schedule a reminder.</>}</SheetDescription>}
        </SheetHeader>
        <SheetBody className="flex flex-col gap-2">
          {!reminders.length ? <Status>{t.empty}</Status> : <DetailRows>{reminders.map(item =>
            <li key={item.replyTo?.key ?? "chat"}>
              <Button type="button" variant="ghost" size="item" disabled={isClosedTaskStatus(task.status)} onClick={() => setSubject(item)}>
                <Item inset={false} start={<Icon icon={Bell} tone="muted" />} labelLines={2}
                  label={item.text ?? item.replyTo?.text ?? t.thisChat}
                  description={<time dateTime={new Date(item.at).toISOString()}>{dueLabel(item.at, language)}</time>}
                  end={!isClosedTaskStatus(task.status) && <Icon icon={ChevronRight} size="inline" tone="muted" />} />
              </Button>
            </li>)}</DetailRows>}
          {!isClosedTaskStatus(task.status) && !reminders.some(item => !item.replyTo) && <Button variant="secondary" shape="pill" onClick={() => setSubject(roomSubject)}>
            <Plus data-icon="inline-start" />{t.add}
          </Button>}
        </SheetBody>
      </>}
    </SheetContent>
  </Sheet>;
}
