import { AssistantMessage, UserBubble } from "./ChatMessage";
import { PinkyChatActions } from "./pinky/PinkyChatActions";
import { PinkyClarification, PinkyDecision } from "./pinky/PinkyDecision";
import { PinkyMessage, PinkyReport } from "./pinky/PinkyMessage";
import {
  visibleWorkerText,
  pinkyReplyTarget,
  readPinkyReply,
  legacyPinkyCaption,
  type ConversationContentRef,
  type TranscriptRow as ConversationRow,
  AttachmentSchema,
  type PendingMessage,
  SelectedSkillsSchema,
  type AgentEventKind,
  type LogItem,
  attachmentUrl,
} from "@palmagent/shared";
import { ConversationContent } from "./ConversationDetails";
import { createContext, useContext, memo, type ComponentType, type HTMLAttributes, type ReactNode } from "react";
import { QuestionRecord } from "./QuestionRecord";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, type LucideProps, Terminal, Wrench } from "lucide-react";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/shared/ui/trace";
import { cn } from "@/shared/lib/utils";
import { describeEvent } from "@/format";
import { ImagePreview, ImageMessageContext } from "@/components/ImagePreview";
import { failed, runInterrupted, type RunFailure, payload } from "@/transcript";
import { imagePathSource } from "@/image-source";
import { ApprovalRequest } from "./ApprovalCard";

// Kind → foreground token (dual-theme; no inline hex). assistant prose floats in
// strong text; machinery (tool_call/result/status/error/etc.) reads as a quieter,
// rail-grouped band beneath it.
const KIND_CLASS: Record<AgentEventKind, string> = {
  assistant_text: "text-strong",
  output_image: "text-strong",
  status: "text-faint",
  tool_call: "text-tool-call",
  tool_result: "text-muted-foreground",
  result: "text-info",
  error: "text-destructive",
  approval_request: "text-warning",
  question: "text-question-fg",
};

// Left-rail color per machinery kind — the 2px border that groups a run of
// machinery lines into one visual band.
const KIND_RAIL: Record<Exclude<AgentEventKind, "assistant_text" | "question" | "output_image">, string> = {
  status: "border-l-border",
  tool_call: "border-l-tool-call/60",
  tool_result: "border-l-border",
  result: "border-l-blue/60",
  error: "border-l-destructive/60",
  approval_request: "border-l-amber/60",
};

// A tiny leading glyph per machinery kind — additive, scannable.
const KIND_ICON: Partial<Record<AgentEventKind, ComponentType<LucideProps>>> = {
  tool_call: Wrench,
  tool_result: CheckCircle2,
  result: CheckCircle2,
  status: Terminal,
  error: AlertTriangle,
  approval_request: AlertTriangle,
  question: CircleHelp,
};

// One machinery line: a rail-bordered mono row with a leading glyph + a faint
// kind eyebrow + the formatted detail. When there's more behind the one-line
// summary (`full !== detail`) the whole row becomes a tap target (progressive
// disclosure) that toggles to the full, untruncated output — a quiet chevron on
// the right is the only added chrome, and long content wraps/scrolls INSIDE the
// pane (never widening the document). Groups visually with adjacent machinery.
function MachineryLine({
  kind,
  detail,
  full,
  expanded,
  onToggle,
}: {
  kind: Exclude<AgentEventKind, "assistant_text" | "question" | "output_image">;
  detail: string;
  full: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const Icon = KIND_ICON[kind];
  const canExpand = full !== detail;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  // Only expandable rows get button semantics — a short, fully-shown line stays a
  // plain div (no spurious "button" announced to screen readers, no tap effect).
  const interactive: HTMLAttributes<HTMLDivElement> = canExpand
    ? {
        role: "button",
        tabIndex: 0,
        "aria-expanded": expanded,
        onClick: onToggle,
        onKeyDown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        },
      }
    : {};
  return (
    <div
      className={cn(
        "mb-1.5 flex gap-2 border-l-2 pl-3 font-mono break-words whitespace-pre-wrap [overflow-wrap:anywhere]",
        KIND_RAIL[kind],
        canExpand && "cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
      )}
      {...interactive}
    >
      {Icon && <Icon className={cn("mt-[3px] size-3 shrink-0", KIND_CLASS[kind])} aria-hidden />}
      <div className={cn("min-w-0 flex-1", KIND_CLASS[kind])}>
        <span className="text-faint select-none">{kind}: </span>
        {expanded ? full : detail}
      </div>
      {canExpand && <Chevron className="mt-[3px] size-3 shrink-0 text-faint" aria-hidden />}
    </div>
  );
}

export function ConversationRecord({ taskId, row, onImageLoad, roomMessage = false }: { roomMessage?: boolean; taskId: string; row: ConversationRow & { content?: ConversationContentRef }; onImageLoad: () => void }) {
  const chat = useContext(PinkyChatActions);
  const legacy = useContext(LegacyPinkyContext);
  if (row.content) {
    const item = roomMessage && chat && row.type === "message" ? row.item : undefined;
    const target = item && pinkyReplyTarget(item, legacy);
    return <ConversationContent taskId={taskId} content={row.content}
      preview={row.type === "message" && row.item.kind === "assistant_text" && row.item.text ? <p className="whitespace-pre-wrap">{visibleWorkerText(row.item.messageId, row.item.text)}</p> : undefined}
      wrapPreview={item ? placeholder => <PinkyMessage self={target?.role === "user"} target={target}
        parent={item.kind === "assistant_text" ? item.replyTo : readPinkyReply(payload(item).replyTo)}>{placeholder}</PinkyMessage> : undefined}
      render={loaded => <ConversationRecord taskId={taskId} row={loaded} onImageLoad={onImageLoad} roomMessage={!!item} />} />;
  }
  if (chat && row.type === "failure") return <RunFailureSummary failure={row} />;
  if (chat && row.type === "activity") return null;
  if (row.type === "message" && row.item.kind === "approval_request" && row.approvalDecision) {
    return <ApprovalRequest payload={payload(row.item)} full={JSON.stringify(payload(row.item), null, 2)} decision={row.approvalDecision} />;
  }
  if (row.type === "message") return <EventRow item={row.item} live={false} expanded raw={!roomMessage} toggle={() => {}} onImageLoad={onImageLoad} />;
  return <>{row.items.map(item => <EventRow key={item.key} item={item} live={false} expanded raw toggle={() => {}} onImageLoad={onImageLoad} />)}</>;
}

export const LegacyPinkyContext = createContext(false);

export const EventRow = memo(function EventRow({ item, live, expanded, toggle, onImageLoad, raw = false, questionSubmission }: {
  item: LogItem | PendingMessage; live: boolean; expanded: boolean; toggle: (key: number) => void; onImageLoad: () => void; raw?: boolean; questionSubmission?: Record<string, unknown>;
}) {

  const legacyPinky = useContext(LegacyPinkyContext);
  const pinky = useContext(PinkyChatActions);
  if (!("kind" in item)) return <PinkyMessage self pending parent={item.replyTo}><UserBubble {...item} pinky={!!pinky} onImageLoad={onImageLoad} /></PinkyMessage>;
  const target = pinky && !raw ? pinkyReplyTarget(item, legacyPinky) : undefined;

  // status events with subtype steer/followup + text → render as a user bubble
  if (item.kind === "status") {
    const p = (item.event.payload ?? {}) as Record<string, unknown>;
    const sub = typeof p.subtype === "string" ? p.subtype : "";
    const text = typeof p.text === "string" ? p.text.trim() : "";
    if ((sub === "steer" || sub === "followup" || sub === "dispatch") && (text || p.skills || p.attachments)) {
      const meta = p.queued === true ? "queued" : p.injected === true ? "injected" : undefined;
      const selected = SelectedSkillsSchema.safeParse(p.skills);
      const attachments = AttachmentSchema.array().safeParse(p.attachments);
      const caption = legacyPinky && sub === "dispatch" ? legacyPinkyCaption(text) : text;
      return <PinkyMessage self target={target} text={caption} parent={readPinkyReply(p.replyTo)}><UserBubble pinky={!!pinky} text={caption} authoredText={p.authoredText === true} imageOnly={p.imageOnly === true} meta={meta} skills={selected.success ? selected.data : undefined}
        attachments={attachments.success ? attachments.data : undefined} onImageLoad={onImageLoad} /></PinkyMessage>;
    }
    if (sub === "answer") return <QuestionRecord submission={p} expanded={raw ? undefined : expanded} onToggle={raw ? undefined : () => toggle(item.key)} />;
  }

  // The agent's question itself → a read-only record of what was asked.
  if (item.kind === "question") {
    const qs = item.event.kind === "question" ? item.event.payload?.questions ?? [] : [];
    return <QuestionRecord questions={qs} submission={questionSubmission} expanded={raw ? undefined : expanded} onToggle={raw ? undefined : () => toggle(item.key)} />;
  }

  if (item.kind === "approval_request" && (!raw || pinky)) {
    return <ApprovalRequest payload={payload(item)} full={describeEvent(item.event, { full: true })}
      expanded={expanded} onToggle={() => toggle(item.key)} />;
  }

  if (item.kind === "output_image") {
    if (item.event.kind === "output_image" && "attachmentId" in item.event.payload) {
      return <ImagePreview src={attachmentUrl(item.event.taskId, item.event.payload.attachmentId)} alt="Session output" onLoad={onImageLoad} />;
    }
    if (item.event.kind === "output_image" && "path" in item.event.payload) {
      const source = imagePathSource(item.event.payload.path);
      return <ImageMessageContext.Provider value={item.key}><ImagePreview src={source} alt="Generated image" onLoad={onImageLoad} /></ImageMessageContext.Provider>;
    }
    const img = item.event.payload as { mediaType?: string; data?: string; width?: number; height?: number };
    if (!img.data || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(img.mediaType ?? "")) return null;
    return <figure className="my-3"><ImagePreview src={`data:${img.mediaType};base64,${img.data}`} alt="Session output"
      width={img.width} height={img.height} onLoad={onImageLoad} /><figcaption className="mt-1 text-xs text-muted-foreground">Session output</figcaption></figure>;
  }
  if (item.kind === "assistant_text") {
    const text = visibleWorkerText(item.messageId, item.text);
    const decisionId = item.messageId?.startsWith("pinky-note:decision:") ? item.messageId.slice("pinky-note:decision:".length) : undefined;
    return <PinkyMessage target={target} messageId={item.messageId} text={text} parent={item.replyTo}><ImageMessageContext.Provider value={item.key}><AssistantMessage text={text} streaming={live} generatedImages={item.generatedImages}>
      {target && item.messageId?.startsWith("pinky-note:worker:") && <PinkyReport
        room={pinky?.decisions?.room ?? pinky?.thread?.taskId ?? ""} job={item.messageId.slice("pinky-note:worker:".length)}
        text={visibleWorkerText(item.messageId, item.pinkyReport ?? text)} />}
      {target && item.pinkyOptions && <PinkyClarification target={target} />}
      {decisionId && pinky?.decisions && <PinkyDecision key={decisionId} controls={pinky.decisions} prompt={pinky.decisions.find(decisionId)}
        choice={pinky.conversation?.choices.get(decisionId)} reply={target && pinky.reply ? () => pinky.reply?.(target) : undefined} />}
    </AssistantMessage></ImageMessageContext.Provider></PinkyMessage>;
  }

  return (
    <MachineryLine
      kind={failed(item) ? "error" : item.kind}
      detail={raw ? describeEvent(item.event, { full: true }) : failed(item) && (item.kind === "tool_call" || item.kind === "tool_result") ? "Tool failed — expand for details" : describeEvent(item.event)}
      full={describeEvent(item.event, { full: true })}
      expanded={raw || expanded}
      onToggle={() => toggle(item.key)}
    />
  );
});

export function RunFailureSummary({ failure, open, toggle, children }: { failure: RunFailure; open?: boolean; toggle?: () => void; children?: ReactNode }) {
  const interrupted = runInterrupted(failure);
  const historical = failure.previous || failure.completed;
  const title = failure.previous
    ? interrupted ? "Previous run interrupted" : "Previous run reported an error"
    : failure.completed ? "Earlier errors in this run" : interrupted ? "Run interrupted" : "Run reported an error";
  if (open === undefined || !toggle) return <p role={historical ? undefined : "alert"} className="mb-2 px-2 text-sm text-muted-foreground">{title}</p>;
  return <Trace data-run-failure role={historical ? "group" : "alert"} aria-label={title} className="mb-3">
    <TraceCollapsible open={open} onOpenChange={toggle}>
      <TraceCollapsibleTrigger>
        <TraceLine status={historical ? undefined : "error"}>
          <TraceIcon><AlertTriangle /></TraceIcon>
          <TraceTitle>{title}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        {!historical && <p className="mb-2 text-sm">{interrupted
          ? "This run ended before completing. Send a follow-up to continue."
          : "Review the details if the problem persists."}</p>}
        {open && children}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}
