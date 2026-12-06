import { Pending } from "@/components/ui/spinner";
import { SkillChips } from "./SkillPicker";
import { useState } from "react";
import { messageCaption, type MessageQueue as Queue, type PendingMessage } from "@palmagent/shared";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";
import { useLongPress } from "../hooks/useLongPress";
import { cn } from "../lib/utils";

function QueueItem({ message, index, disabled, pending, onEdit, onSend, onDelete }: {
  message: PendingMessage; index: number; disabled: boolean; pending?: string;
  onEdit: () => void; onSend: () => void; onDelete: () => void;
}) {
  const [panel, setPanel] = useState<"detail" | "actions" | null>(null);
  const press = useLongPress(() => setPanel("actions"), () => setPanel("detail"), disabled);
  const caption = messageCaption(message);
  const summary = caption || message.skills?.[0]?.name || (message.attachments ?? message.images)?.[0]?.file?.name || "";
  const imageCount = message.attachments?.length ?? message.images?.length ?? 0;
  const editing = (message.editingUntil ?? 0) > Date.now();
  return <Popover open={!!panel} onOpenChange={open => { if (!open) setPanel(null); }}>
    <PopoverAnchor asChild>
      <Button type="button" variant="ghost" className={cn("h-auto min-h-11 w-full justify-start touch-pan-y select-none [-webkit-touch-callout:none]", press.pressing && "scale-[0.98]")}
        disabled={disabled} aria-label={`Queued message ${index + 1}: ${summary || `${imageCount} attachment(s)`}`} aria-haspopup="dialog" aria-expanded={!!panel} {...press.handlers}>
        <span className="shrink-0">{index + 1}.</span><span className="truncate">{summary}</span>
        {imageCount ? <span className="shrink-0">· {imageCount} attachment(s)</span> : null}
        <span className="ml-auto shrink-0">{pending ? <Pending>{pending}</Pending> : (editing ? "Editing" : message.status === "queued" ? "" : message.status)}</span>
      </Button>
    </PopoverAnchor>
    <PopoverContent onOpenAutoFocus={press.onOpenAutoFocus} side="top" align="start" className="p-0" aria-label="Queued message">
      <ScrollArea className="max-h-80" contentClassName="p-2">
      {panel === "detail" ? <div className="flex flex-col gap-2 p-2"><SkillChips skills={message.skills} /><p className="whitespace-pre-wrap break-words">{caption || (imageCount ? `${imageCount} attachment(s)` : "")}</p></div> : <div className="flex flex-col gap-1">
        <Button variant="ghost" disabled={message.status !== "queued" || editing} onClick={() => { setPanel(null); onEdit(); }}>Edit prompt</Button>
        <Button variant="ghost" disabled={message.status !== "queued" || editing} onClick={() => { setPanel(null); onSend(); }}>Send now</Button>
        <Button variant="ghost" disabled={message.status === "sending" || editing} onClick={() => { setPanel(null); onDelete(); }}>Remove from queue</Button>
      </div>}
      {message.error && <p role="status" className="p-2 text-sm text-muted-foreground">{message.error}</p>}
      </ScrollArea>
    </PopoverContent>
  </Popover>;
}
export function MessageQueue({ queue, disabled, resumeDisabled, pending, onEdit, onSend, onDelete, onResume }: {
  queue: Queue; disabled: boolean; resumeDisabled: boolean; pending?: { id?: string; label: string }; onEdit: (m: PendingMessage) => void; onSend: (m: PendingMessage) => void;
  onDelete: (m: PendingMessage) => void; onResume: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  if (!queue.messages.length) return null;
  return <section aria-label="Message queue" className="flex flex-col gap-1">
    <div className="flex items-center gap-2">
      <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {queue.paused ? "Queue paused" : "Queue"} · {queue.messages.length}
      </Button>
      {queue.paused && <Button variant="ghost" size="sm" disabled={disabled || resumeDisabled} onClick={onResume}>Resume queue</Button>}
    </div>
    {expanded && <ScrollArea className="max-h-36">
      {queue.messages.map((m, index) => <QueueItem key={m.id} message={m} index={index} disabled={disabled} pending={pending?.id === m.id ? pending.label : undefined}
        onEdit={() => onEdit(m)} onSend={() => onSend(m)} onDelete={() => onDelete(m)} />)}
    </ScrollArea>}
  </section>;
}
