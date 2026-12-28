import { Alert } from "@/components/ui/alert";
import { ComposerAction } from "@/components/ComposerPrimitives";
import { X, ChevronDown, ChevronUp, CornerDownRight, Ellipsis, List, Paperclip, Pencil, Trash2 } from "lucide-react";
import { Pending } from "@/components/ui/spinner";
import { SkillChips } from "@/components/SkillChips";
import { CompactQueue } from "./ConversationDock";
import { DeliveryFeedback } from "./ConversationFeedback";
import { useContext, useState } from "react";
import { messageCaption, type MessageQueue as Queue, type PendingMessage } from "@palmagent/shared";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button, IconButton } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useLongPress } from "@/hooks/useLongPress";
import { cn } from "@/lib/utils";

// The host owns the edit lease and draft. The same action closes the editor
// from the save button and from the composer's keyboard shortcut.
export function queueEditControls({ busy, expired, canSave, finish }: {
  busy: boolean; expired?: boolean; canSave: boolean; finish(save: boolean): void;
}) {
  const sendDisabled = busy || expired || !canSave;
  return {
    sendDisabled,
    header: <div className="flex w-full items-center gap-2">
      <span className="text-sm" role="status">{expired ? "Edit expired — draft preserved" : "Editing queued message"}</span>
      <Button type="button" variant="ghost" size="icon-lg" className="ml-auto shrink-0"
        aria-label="Cancel editing" disabled={busy} onClick={() => finish(false)}><X /></Button>
    </div>,
    controls: <ComposerAction intent="save" aria-label="Save queued message"
      disabled={sendDisabled} onClick={() => finish(true)} />,
  };
}

const queueActionStyle = "min-h-(--pds-touch) gap-4 rounded-2xl px-4 py-1 text-left text-lg whitespace-normal wrap-anywhere";

function QueueItem({ message, index, steering, disabled, pending, onEdit, onSend, onDelete }: {
  message: PendingMessage; index: number; steering: boolean; disabled: boolean; pending?: string;
  onEdit: () => void; onSend: () => void; onDelete: () => void;
}) {
  const [panel, setPanel] = useState<"detail" | "actions" | null>(null);
  const press = useLongPress(() => setPanel("actions"), () => setPanel("detail"), disabled);
  const caption = messageCaption(message);
  const summary = caption || message.skills?.[0]?.name || (message.attachments ?? message.images)?.[0]?.file?.name || "";
  const imageCount = message.attachments?.length ?? message.images?.length ?? 0;
  const attachments = imageCount ? `${imageCount} attachment${imageCount === 1 ? "" : "s"}` : "";
  const description = [summary, attachments].filter(Boolean).join(", ");
  const editing = (message.editingUntil ?? 0) > Date.now();
  const status = editing ? "Editing" : message.status === "queued" ? "" : message.status;
  return <Popover open={!!panel} onOpenChange={open => setPanel(open ? "actions" : null)}>
    <PopoverAnchor asChild>
      <div className="ml-auto flex w-fit max-w-full @min-[30rem]/conversation:max-w-[85%] items-center rounded-full bg-muted">
        <Button type="button" variant="ghost" shape="pill" className={cn("min-w-0 shrink justify-start pr-0 text-sm touch-pan-y select-none [-webkit-touch-callout:none] focus-visible:ring-inset", press.pressing && "scale-[0.98]")}
          disabled={disabled} aria-label={`Queued message ${index + 1}: ${description}`} aria-haspopup="dialog" aria-expanded={panel === "detail"} {...press.handlers}>
          {imageCount ? <Paperclip className="text-muted-foreground" /> : <List className="text-muted-foreground" />}
          <span className="truncate">{summary || attachments}</span>
          {status && !pending && <span className="shrink-0 text-xs">{status}</span>}
        </Button>
        {pending ? <span role="status" className="shrink-0 px-3 text-xs"><Pending>{pending}</Pending></span> : <PopoverTrigger asChild>
          <IconButton disabled={disabled} aria-label={`Actions for queued message ${index + 1}`} className="text-muted-foreground focus-visible:ring-inset"><Ellipsis /></IconButton>
        </PopoverTrigger>}
      </div>
    </PopoverAnchor>
    <PopoverContent onOpenAutoFocus={press.onOpenAutoFocus} side="top" align="end" collisionPadding={8}
      className={cn("max-h-(--radix-popover-content-available-height) max-w-(--radix-popover-content-available-width) p-0",
        panel !== "detail" && "w-56 rounded-(--pds-radius-large) shadow-xl")} aria-label="Queued message">
      <ScrollArea className="max-h-80" contentClassName="p-2">
        {panel === "detail" ? <div className="flex flex-col gap-2 p-2">
          <SkillChips skills={message.skills} />
          {caption && <p className="whitespace-pre-wrap wrap-anywhere">{caption}</p>}
          {attachments && <p className="text-sm text-muted-foreground">{attachments}</p>}
        </div> : <div className="flex flex-col gap-1">
          <Button variant="ghost" size="item" className={queueActionStyle} disabled={disabled || message.status !== "queued" || editing}
            onClick={() => { setPanel(null); onEdit(); }}>
            <Pencil className="size-5" />Edit message
          </Button>
          <Button variant="ghost" size="item" className={queueActionStyle} disabled={disabled || message.status !== "queued" || editing}
            onClick={() => { setPanel(null); onSend(); }}>
            <CornerDownRight className="size-5" />{steering ? "Steer instead" : "Send now"}
          </Button>
          <Button variant="ghost" size="item" className={cn(queueActionStyle, "text-destructive")} disabled={disabled || message.status === "sending" || editing}
            onClick={() => { setPanel(null); onDelete(); }}>
            <Trash2 className="size-5" />Cancel message
          </Button>
        </div>}
        {message.error && <p role="status" className="p-2 text-sm wrap-anywhere text-muted-foreground">{message.error}</p>}
      </ScrollArea>
    </PopoverContent>
  </Popover>;
}
export function MessageQueue({ queue, disabled, resumeDisabled, pending, onEdit, onSend, onDelete, onResume }: {
  queue: Queue; disabled: boolean; resumeDisabled: boolean; pending?: { id?: string; label: string }; onEdit: (m: PendingMessage) => void; onSend: (m: PendingMessage) => void;
  onDelete: (m: PendingMessage) => void; onResume: () => void;
}) {
  const compact = useContext(CompactQueue);
  const [preference, setExpanded] = useState<boolean>();
  const expanded = preference ?? !compact;
  if (!queue.messages.length) return null;
  const showHeader = queue.paused || queue.messages.length > 1;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <section aria-label="Message queue" className={cn("ml-auto flex min-w-0 max-w-full flex-col gap-1", (!showHeader || expanded) && "w-full")}>
    {showHeader && <div className="flex w-fit max-w-full flex-wrap items-center justify-end gap-1 self-end rounded-2xl bg-background">
      {!expanded && pending && queue.messages.some(message => message.id === pending.id) &&
        <span role="status" className="px-2 text-xs"><Pending>{pending.label}</Pending></span>}
      <Button variant="ghost" size="sm" shape="pill" aria-expanded={expanded}
        onMouseDown={event => event.preventDefault()} onClick={() => setExpanded(!expanded)}>
        <List />{queue.paused ? "Queue paused" : "Queue"} · {queue.messages.length}<Chevron />
      </Button>
      {queue.paused && <Button variant="ghost" size="sm" disabled={disabled || resumeDisabled} onClick={onResume}>Resume queue</Button>}
    </div>}
    {(!showHeader || expanded) && <ScrollArea data-pds-queue="" className="max-h-36" contentClassName="flex flex-col gap-1">
      {queue.messages.map((m, index) => <QueueItem key={m.id} message={m} index={index} steering={!!queue.runId} disabled={disabled} pending={pending?.id === m.id ? pending.label : undefined}
        onEdit={() => onEdit(m)} onSend={() => onSend(m)} onDelete={() => onDelete(m)} />)}
    </ScrollArea>}
  </section>;
}

// A delivery receipt is not a waiting turn, even though both share server storage.
export function isWaitingMessage(message: PendingMessage) {
  return message.mode === "queue" && message.status === "queued";
}

export type DeliveryControls = {
  messages: PendingMessage[]; paused: boolean; disabled: boolean; resumeDisabled: boolean;
  onDelete: (message: PendingMessage) => void; onResume: () => void;
  recovery?: { retry: () => void; check: () => void };
  pendingHint?: string;
  waitingForConnection?: boolean;
};

// Normal delivery uses the transcript's Working label. Only actionable states
// need extra UI, beside the message they describe rather than in the composer.
export function MessageDelivery({ message, paused, disabled, resumeDisabled, onDelete, onResume, recovery, pendingHint, inline }: Omit<DeliveryControls, "messages"> & {
  message: PendingMessage; inline?: boolean;
}) {
  const uncertain = message.status === "unknown";
  const rejected = message.status === "rejected";
  const waiting = message.status === "queued" && paused;
  if (uncertain || rejected) {
    const action = inline ? { shape: "pill", size: "sm" } as const : {};
    const caution = uncertain && !recovery && <p>Check the conversation before sending again. Dismissing this notice does not undo delivery.</p>;
    const actions = recovery ? <>
      {uncertain && <Button {...action} variant={inline ? "secondary" : "ghost"} disabled={disabled} onClick={recovery.check}>Check status</Button>}
      <Button {...action} variant={inline && uncertain ? "ghost" : "secondary"} disabled={disabled} onClick={recovery.retry}>Retry</Button>
      {rejected && <Button {...action} variant="ghost" disabled={disabled} onClick={() => onDelete(message)}>Edit message</Button>}
    </> : <Button {...action} variant="ghost" size="sm" disabled={disabled} aria-label="Dismiss delivery notice" onClick={() => onDelete(message)}>
      {inline ? "Dismiss" : "Dismiss delivery notice"}
    </Button>;
    if (inline) return <DeliveryFeedback uncertain={uncertain} detail={<>{message.error && <p>{message.error}</p>}{caution}</>}>
      {actions}
    </DeliveryFeedback>;
    return <Alert className="mb-3 font-sans" variant={uncertain ? "warning" : "destructive"}>
      <p className="font-semibold">{uncertain ? "Delivery unconfirmed" : "Not sent"}</p>
      <p className="wrap-anywhere">{message.error ?? (uncertain ? "Delivery could not be confirmed." : "The agent could not accept this message.")}</p>
      {caution}
      {recovery ? <div className="flex flex-wrap gap-2">{actions}</div> : actions}
    </Alert>;
  }
  if (waiting) return <div className="mb-3 flex flex-wrap items-center justify-end gap-2 font-sans">
    <span className="text-sm text-muted-foreground">Send paused</span>
    <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onDelete(message)}>Cancel send</Button>
    <Button variant="ghost" size="sm" disabled={disabled || resumeDisabled} onClick={onResume}>Resume delivery</Button>
  </div>;
  return message.status === "sending" && pendingHint
    ? <p role="status" className="mb-3 font-sans text-sm text-muted-foreground"><Pending>{pendingHint}</Pending></p> : null;
}
