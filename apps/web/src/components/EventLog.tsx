import { Pending } from "@/components/ui/spinner";
import { AssistantMessage, UserBubble } from "./ChatMessage";
export { UserBubble } from "./ChatMessage";
import { PinkyChatActions } from "./PinkyChatActions";
import { PinkyClarification, PinkyDecision } from "./PinkyDecision";
import { PinkyTime, pinkyTimeBreak } from "./PinkyTime";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyWorking } from "./PinkyWorking";
import { PinkyMessage, PinkyReport } from "./PinkyMessage";
import { pinkyOperations, type PinkyOperation, pinkyReplyTarget, readPinkyReply, legacyPinkyCaption } from "@palmagent/shared";
import { ConversationContent } from "./ConversationDetails";
import type { ConversationContentRef, ConversationItem, TranscriptRow as ConversationRow } from "@palmagent/shared";
import { AttachmentSchema, type PendingMessage, type TaskState, SelectedSkillsSchema } from "@palmagent/shared";
import { readUpdateSnapshot, useUpdateSnapshot, useUpdateState } from "../update-state";
import { createContext, useContext, forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type HTMLAttributes, type RefObject, type ReactNode } from "react";
import { QuestionRecord } from "./QuestionRecord";
import type { AgentEventKind } from "@palmagent/shared";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  type LucideProps,
  Terminal,
  Wrench,
} from "lucide-react";
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";
import { Virtuoso, type SizeFunction, type StateSnapshot, type VirtuosoHandle } from "react-virtuoso";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { MessageScroller, MessageScrollerProvider, MessageScrollerViewport, MessageScrollerContent, MessageScrollerButton, useMessageScroller } from "./ui/message-scroller";
import { ScrollBar } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { describeEvent } from "../format";
import type { LogItem } from "../hooks/useTaskStream";
import { ImagePreview, ImageTaskContext, ImageMessageContext, ImageWorkspaceContext } from "./ImagePreview";
import { failed, runInterrupted, type Activity, type RunFailure } from "../transcript";
import { MessageDelivery, type DeliveryControls } from "@/design-system/product/MessageQueue";
import { WorkingLabel } from "./WorkingLabel";
import { transcriptActivity } from "../transcript-activity";
import { Feedback } from "@/design-system/patterns/Feedback";
import { ConversationLoading } from "./ConversationLoading";
import { HistoryFeedback } from "@/design-system/product/ConversationFeedback";
import { ActivityTrace } from "./ActivityTrace";
import { imagePathSource } from "../image-source";
import { attachmentUrl, projectConversation } from "@palmagent/shared";
import { ApprovalRequest } from "./ApprovalCard";
import { ApprovalCard, type ApprovalControls } from "@/design-system/product/Decision";
import { payload } from "../transcript";
import type { TaskHistoryControls } from "../task-history-state";
import { shouldResumeReading } from "../navigation";
import { createPortal } from "react-dom";
import { MessageIndex, type MessageLink } from "@/design-system/product/MessageIndex";
import { queryClient, taskHistoryKey } from "../task-history-query";
import { useHistoryPrefetch } from "../hooks/useHistoryPrefetch";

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

type TranscriptRow = { key: string; seq: number; timeBreak?: number; content?: ConversationContentRef; revision?: number } & (
  | { type: "prompt"; text: string; skills?: TaskState["skills"]; authoredText?: boolean }
  | { type: "delivery"; delivery: PendingMessage }
  | { type: "approval"; controls: ApprovalControls }
  | { type: "working"; operation?: PinkyOperation }
  | { type: "message"; item: LogItem; approvalDecision?: "approve" | "deny"; questionSubmission?: Record<string, unknown>; delivery?: PendingMessage }
  | { type: "activity"; activity: Activity; open: boolean; waiting?: boolean; detailsLoading?: boolean; detailsError?: boolean; retryDetails?: () => unknown }
  | { type: "failure"; failure: RunFailure; open: boolean }
);
function messageLink(row: TranscriptRow, legacyPinky: boolean): MessageLink | undefined {
  const { key } = row;
  if (row.type === "prompt") return { key, author: "user", text: row.text };
  if (row.type !== "message") return;
  const { item } = row;
  if (item.kind === "assistant_text") return { key, author: "assistant", text: item.text };
  if (item.kind === "question" && item.event.kind === "question") {
    return { key, author: "assistant", text: item.event.payload.questions.map(q => q.question).join(" ") };
  }
  if (item.kind !== "status") return;
  const p = payload(item);
  if (p.subtype !== "dispatch" && p.subtype !== "followup" && p.subtype !== "steer") return;
  const text = typeof p.text === "string" ? p.text.trim() : "";
  if (!text && !p.attachments && !p.skills) return;
  const caption = legacyPinky && p.subtype === "dispatch" ? legacyPinkyCaption(text) : text;
  return { key, author: "user", text: caption || (p.attachments ? "Attachment" : "Skill") };
}

type HistoryControls = {
  indexSlot?: HTMLElement | null;
  taskId?: string;
  history: TaskHistoryControls;
  onScrollPosition?: (element: HTMLElement) => void;
};

export function ConversationRecord({ taskId, row, onImageLoad, roomMessage = false }: { roomMessage?: boolean; taskId: string; row: ConversationRow & { content?: ConversationContentRef }; onImageLoad: () => void }) {
  const chat = useContext(PinkyChatActions);
  const legacy = useContext(LegacyPinkyContext);
  if (row.content) {
    const item = roomMessage && chat && row.type === "message" ? row.item : undefined;
    const target = item && pinkyReplyTarget(item, legacy);
    return <ConversationContent taskId={taskId} content={row.content}
      preview={row.type === "message" && row.item.kind === "assistant_text" && row.item.text ? <p className="whitespace-pre-wrap">{row.item.text}</p> : undefined}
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

// Filter before virtualization: invisible rows must not create zero-height items.
function visible(item: LogItem): boolean {
  if (item.kind !== "output_image") return true;
  const p = item.event.payload as { mediaType?: string; data?: string };
  if (item.event.kind === "output_image" && ("path" in item.event.payload || "attachmentId" in item.event.payload)) return true;
  return !!p?.data && ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(p.mediaType ?? "");
}

export const LegacyPinkyContext = createContext(false);

const EventRow = memo(function EventRow({ item, live, expanded, toggle, onImageLoad, raw = false, questionSubmission }: {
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
    const decisionId = item.messageId?.startsWith("pinky-note:decision:") ? item.messageId.slice("pinky-note:decision:".length) : undefined;
    return <PinkyMessage target={target} messageId={item.messageId} text={item.text} parent={item.replyTo}><ImageMessageContext.Provider value={item.key}><AssistantMessage text={item.text} streaming={live} generatedImages={item.generatedImages}>
      {target && item.messageId?.startsWith("pinky-note:worker:") && item.pinkyReport && <PinkyReport text={item.pinkyReport} />}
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

function RunFailureSummary({ failure, open, toggle, children }: { failure: RunFailure; open?: boolean; toggle?: () => void; children?: ReactNode }) {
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

function HistoryHeader({ context }: { context?: HistoryControls }) {
  const pinky = useContext(PinkyChatActions);
  const { initial, earlier, retryInitial, loadEarlier } = context?.history ?? {};
  const error = initial?.status === "error" ? { message: initial.message, retry: retryInitial, label: "Retry loading conversation" }
    : earlier?.status === "error" ? { message: earlier.message, retry: loadEarlier, label: "Retry loading earlier messages" } : undefined;
  const paused = initial?.status === "paused" || earlier?.status === "paused";
  const sentinel = useHistoryPrefetch({ earlier, loadEarlier });
  // Keep the first message below the floating toolbar even when no older page
  // remains. The fixed height also avoids anchor shifts as history exhausts.
  return <div data-transcript-top-inset className={cn(
    "relative font-sans",
    error
      ? "flex flex-col items-center gap-1 px-4 pt-[calc(var(--pds-header-height)+var(--pds-space-group))] pb-3"
      : "h-[calc(var(--pds-header-height)+var(--pds-space-group))]",
  )}>
    <div ref={sentinel} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px" />
    {!pinky ? (error || paused || earlier?.status === "loading") && <div className={error ? "max-w-full" : "absolute inset-x-0 bottom-0"}>
      <HistoryFeedback initial={initial?.status === "error"} error={error?.message} retry={error?.retry} paused={paused} />
    </div> : error ? <Feedback state="error" retry={error.retry && { busy: false, onRetry: error.retry, label: error.label }}>
      {error.message}
    </Feedback> : paused || earlier?.status === "loading" ? <div role="status" className="absolute inset-x-0 bottom-0 h-4 text-center text-xs leading-4 text-muted-foreground">
      {paused ? "Waiting for connection…" : <Pending>Loading earlier messages…</Pending>}
    </div> : null}
  </div>;
}
// One viewport serves all three components: Radix supplies the scrollbar,
// Virtuoso measures and anchors rows, and MessageScroller supplies scroll commands.
const TranscriptScroller = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & { context: HistoryControls }>(
  function TranscriptScroller({ context, onScroll, children, ...props }, ref) {
    return <ScrollAreaPrimitive.Viewport asChild>
      <MessageScrollerViewport {...props} ref={ref} data-transcript-viewport="" aria-label="Session transcript"
        preserveScrollOnPrepend={false}
        className="h-full w-full scroll-pb-(--dock-bottom) data-selecting:scroll-pb-0 text-[13px] [overflow-anchor:none]"
        onScroll={(event) => {
          context.onScrollPosition?.(event.currentTarget);
          onScroll?.(event);
        }}>
        {children}
      </MessageScrollerViewport>
    </ScrollAreaPrimitive.Viewport>;
  },
);
const TranscriptList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & { context: HistoryControls }>(
  function TranscriptList({ context: _context, ...props }, ref) {
    // Measure the virtual list, including its padding for unmounted rows. An
    // absolutely positioned viewport cannot size an outer content wrapper.
    // Virtuoso reads row-gap even for block layout; rows own their spacing.
    // Do not mark the list aria-live: modal isolation deliberately leaves live
    // regions exposed, which would keep background transcript controls readable.
    return <MessageScrollerContent {...props} ref={ref} data-transcript-items
      className="block min-h-0 gap-0" />;
  },
);
const VIRTUAL_COMPONENTS = { Scroller: TranscriptScroller, List: TranscriptList, Header: HistoryHeader, Footer: () => <div className="h-[calc(0.5rem+var(--dock-bottom,0px))]" /> };
const rowKey = (_index: number, item: TranscriptRow) => item.key;
// Preserve fractional line heights; rounding each row accumulates drift across
// a prepended page and disagrees with the browser's actual layout.
const rowSize: SizeFunction = (element, field) => element.getBoundingClientRect()[field === "offsetHeight" ? "height" : "width"];
function activityRowKey(activity: Activity, historyFloor?: number): string {
  // Prepending an older page can extend this Activity backward. Keep its row
  // identity on the first event from the initially loaded range; older-only
  // groups use their newest member so subsequent prepends do not remount them.
  if (activity.disclosureKey !== undefined) return `activity-${activity.disclosureKey}`;
  const stableMember = historyFloor === undefined ? undefined
    : activity.items.find((item) => item.key >= historyFloor)?.key ?? activity.items.at(-1)?.key;
  return `activity-${stableMember ?? activity.key}`;
}

type ReadingPosition = { state: StateSnapshot; following: boolean; first: number };
// A position belongs to the same cached history and expires with it.
const readingPositions = new WeakMap<object, ReadingPosition>();
function cachedHistory(taskId?: string) {
  if (!taskId) return;
  return queryClient.getQueryCache().find({ queryKey: taskHistoryKey(taskId), exact: true });
}

// Keep the existing Radix viewport/scrollbar, with Virtuoso measuring dynamic
// rows inside it. Whole-message page boundaries keep existing row keys stable.
function VirtualTranscript({ taskId, indexSlot, rows, running, sourceLog, liveKey, toggled, toggle, toggleStep, toggleActivity, following, onFollowingChange, delivery, ...context }: {
  rows: TranscriptRow[]; running: boolean; sourceLog: LogItem[]; liveKey?: number; delivery?: DeliveryControls;
  toggled: Set<number>; toggle: (key: number) => void;
  toggleStep: (key: number, open: boolean) => void;
  toggleActivity: (activity: Activity, open: boolean) => void; following: RefObject<boolean>;
  onFollowingChange: (following: boolean) => void;
} & HistoryControls) {
  const { scrollToEnd } = useMessageScroller();
  const ko = usePinkyLanguage() === "ko";
  const pinky = !!useContext(PinkyChatActions);
  const virtuoso = useRef<VirtuosoHandle>(null);
  // Keep the measured first row for Trace-led histories and their prepend
  // anchors. A long first answer, after any introductory prompt, is an outlier
  // and must not become the estimate for every unmeasured row.
  const [initialItemHeight] = useState(() => {
    const first = rows.find(row => row.type !== "prompt");
    return first?.type === "message" && first.item.kind === "assistant_text" && first.item.text.length > 4000 ? 80 : undefined;
  });
  const [saved] = useState(() => {
    const history = shouldResumeReading() && cachedHistory(taskId);
    return readUpdateSnapshot<ReadingPosition>(`scroll:${location.hash}`) ?? (history ? readingPositions.get(history) : undefined);
  });
  const initialized = useRef(!!saved);
  const [positioned, setPositioned] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const approvalIndex = rows.findIndex(row => row.type === "approval");
  const [approvalNode, setApprovalNode] = useState<HTMLDivElement | null>(null);
  const [approvalVisible, setApprovalVisible] = useState(false);
  useEffect(() => {
    setApprovalVisible(false);
    if (!approvalNode) return;
    const observer = new IntersectionObserver(([entry]) => setApprovalVisible(entry.isIntersecting), { root: viewport.current });
    observer.observe(approvalNode);
    return () => observer.disconnect();
  }, [approvalNode]);
  const [scrolling, setScrolling] = useState(false);
  const scrollIdleTimer = useRef<number | undefined>(undefined);
  const markScrollActivity = useCallback(() => {
    setScrolling(true);
    clearTimeout(scrollIdleTimer.current);
    scrollIdleTimer.current = window.setTimeout(() => {
      scrollIdleTimer.current = undefined;
      setScrolling(false);
    }, 200);
  }, []);
  const jumpButton = useRef<HTMLButtonElement>(null);
  const snapshot = useCallback(() => {
    let state: StateSnapshot | undefined;
    virtuoso.current?.getState((value) => { state = value; });
    return state ? { state, following: following.current, first: indexing.current.first } : undefined;
  }, [following]);
  useUpdateSnapshot(`scroll:${location.hash}`, snapshot);
  useLayoutEffect(() => { if (saved) following.current = saved.following; }, [following, saved]);
  useLayoutEffect(() => () => {
    const history = cachedHistory(taskId);
    if (!history) return;
    const position = !following.current && snapshot();
    if (position) readingPositions.set(history, position);
    else readingPositions.delete(history);
  }, [taskId, following, snapshot]);

  const restoring = useRef(false);
  const viewport = useRef<HTMLElement | null>(null);
  const followFrame = useRef(0);
  const jumping = useRef(false);
  const updateJump = useCallback(() => {
    const el = viewport.current;
    if (!el || !initialized.current) return;
    const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
    // Keep the control through an explicit jump; separate show/hide thresholds
    // avoid flicker from small height corrections near the bottom.
    setShowJump(shown => jumping.current || (!following.current && gap > (shown ? 80 : 120)));
  }, []);
  const lastScrollTop = useRef<number | undefined>(undefined);
  useLayoutEffect(() => { lastScrollTop.current = viewport.current?.scrollTop ?? 0; }, []);
  const onScrollPosition = useCallback((el: HTMLElement) => {
    if (scrollIdleTimer.current !== undefined) markScrollActivity();
    const previousTop = lastScrollTop.current;
    lastScrollTop.current = el.scrollTop;
    if (initialized.current && !restoring.current && previousTop !== undefined && el.scrollTop > previousTop
      && el.scrollHeight - el.clientHeight - el.scrollTop < 8) {
      jumping.current = false;
      onFollowingChange(true);
    }
    updateJump();
  }, [onFollowingChange, updateJump, markScrollActivity]);
  const followBottom = useCallback(() => {
    cancelAnimationFrame(followFrame.current);
    followFrame.current = requestAnimationFrame(() => {
      // Virtuoso can finish a measurement after the user starts reading. Check
      // intent here, then use the controller against the committed layout.
      const el = viewport.current;
      if (el && initialized.current && following.current && !jumping.current) {
        if (!el.hasAttribute("data-selecting")) scrollToEnd({ behavior: "instant" });
        // If output grew during selection, keep the reading position until
        // the reader returns to the bottom. A selection alone need not unpin it.
        else if (el.scrollHeight - el.clientHeight - el.scrollTop > 1) onFollowingChange(false);
      }
      updateJump();
    });
  }, [scrollToEnd, following, onFollowingChange, updateJump]);
  const jumpToBottom = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    if (document.activeElement === jumpButton.current) el.focus({ preventScroll: true });
    restoring.current = false;
    initialized.current = true;
    const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches && gap <= el.clientHeight;
    jumping.current = smooth;
    scrollToEnd({ behavior: smooth ? "smooth" : "instant" });
    if (!smooth) onFollowingChange(true);
    updateJump();
  }, [scrollToEnd, onFollowingChange, updateJump]);
  // Let Virtuoso restore its measurements and position before following output.
  // The initial list is still hidden.
  useLayoutEffect(() => {
    let frame = 0, stable = 0;
    let previous: string | undefined;
    const initialize = () => {
      const el = viewport.current;
      const list = el?.querySelector<HTMLElement>("[data-transcript-items]");
      if (el && list && getComputedStyle(list).visibility !== "hidden") {
        // Visible rows are ready to replace the placeholder even if a live
        // answer keeps changing height. Bottom-follow settling is independent.
        setPositioned(true);
        updateJump();
        if (initialized.current) { onFollowingChange(following.current); return; }
        const position = `${el.scrollTop}:${el.scrollHeight}:${el.clientHeight}`;
        stable = previous === position ? stable + 1 : 0;
        previous = position;
        if (stable >= 2) {
          initialized.current = true;
          lastScrollTop.current = el.scrollTop;
          onFollowingChange(following.current);
          followBottom();
          return;
        }
      }
      frame = requestAnimationFrame(initialize);
    };
    frame = requestAnimationFrame(initialize);
    return () => cancelAnimationFrame(frame);
  }, [followBottom, updateJump, onFollowingChange, following]);
  useEffect(() => () => {
    cancelAnimationFrame(followFrame.current);
    clearTimeout(scrollIdleTimer.current);
  }, []);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const cancelRestore = () => {
      restoring.current = false;
    };
    const pause = () => {
      cancelRestore();
      // Snapshot the DOM now: its last follow write may still have a scroll
      // notification queued, which must not look like new downward movement.
      lastScrollTop.current = el.scrollTop;
      initialized.current = true;
      onFollowingChange(false);
      jumping.current = false;
      el.scrollTo({ top: el.scrollTop, behavior: "instant" });
      updateJump();
    };
    const wheel = (event: WheelEvent) => {
      if (event.deltaY !== 0) markScrollActivity();
      if (event.deltaY < 0) pause();
      else if (event.deltaY > 0) cancelRestore();
    };
    let touchY: number | undefined;
    const touchStart = (event: TouchEvent) => {
      cancelRestore();
      touchY = event.touches[0]?.clientY;
    };
    const touchMove = (event: TouchEvent) => {
      const next = event.touches[0]?.clientY;
      if (next !== undefined && touchY !== undefined && next !== touchY) markScrollActivity();
      if (next !== undefined && touchY !== undefined && next > touchY) pause();
      touchY = next;
    };
    const key = (event: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home", "ArrowDown", "PageDown", "End", " "].includes(event.key)) markScrollActivity();
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) pause();
      else if (["ArrowDown", "PageDown", "End", " "].includes(event.key)) cancelRestore();
    };
    // Chromium starts native drag autoscroll at the scroll-padding edge.
    // Keep the full viewport available until the selection is dismissed.
    const selectionChanged = () => {
      const selection = el.ownerDocument.getSelection();
      el.toggleAttribute("data-selecting", !!selection && !selection.isCollapsed && el.contains(selection.anchorNode));
    };
    const root = el.closest("[data-transcript-root]");
    const scrollbar = (event: Event) => {
      if (event instanceof PointerEvent && event.type === "pointermove" && !(event.buttons & 1)) return;
      if (event.target instanceof Element && event.target.closest('[data-slot="scroll-area-scrollbar"]')) {
        markScrollActivity();
        if (event.type === "pointerdown") pause();
      }
    };
    el.ownerDocument.addEventListener("selectionchange", selectionChanged);
    selectionChanged();
    root?.addEventListener("pointerdown", scrollbar, { capture: true, passive: true });
    root?.addEventListener("pointermove", scrollbar, { capture: true, passive: true });
    el.addEventListener("wheel", wheel, { passive: true });
    el.addEventListener("touchstart", touchStart, { passive: true });
    el.addEventListener("touchmove", touchMove, { passive: true });
    el.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touchStart);
      el.removeEventListener("touchmove", touchMove);
      el.removeEventListener("keydown", key);
      el.ownerDocument.removeEventListener("selectionchange", selectionChanged);
      el.removeAttribute("data-selecting");
      root?.removeEventListener("pointerdown", scrollbar, true);
      root?.removeEventListener("pointermove", scrollbar, true);
    };
  }, [updateJump, markScrollActivity, onFollowingChange]);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(followBottom);
    observer.observe(el);
    return () => observer.disconnect();
  }, [followBottom]);
  const indexing = useRef({ rows, first: saved?.first ?? 1_000_000_000 });
  const previous = indexing.current;
  if (rows !== previous.rows) {
    if (rows[0].seq < previous.rows[0].seq) {
      const positions = new Map(rows.map((row, index) => [row.key, index]));
      const oldIndex = previous.rows.findIndex((row) => positions.has(row.key));
      if (oldIndex >= 0) previous.first -= positions.get(previous.rows[oldIndex].key)! - oldIndex;
    }
    previous.rows = rows;
  }
  const firstItemIndex = previous.first;
  // Virtuoso retains the reading row through prepend measurement, including
  // the unloaded top. Do not replay a second scroll target from this component.
  // A disclosure changes measured height without prepending data. Keep the
  // interacted row in view while Virtuoso refines its estimates, including when
  // the expanded row was taller than the entire viewport.
  const disclosure = useRef<{ key: string; offset: number; step?: number }>(undefined);
  const rememberDisclosure = useCallback((key: string, step?: number) => {
    const el = viewport.current;
    const row = el?.querySelector<HTMLElement>(`[data-row-key="${key}"]`);
    if (!el || !row) return;
    const anchor = step === undefined ? row : row.querySelector<HTMLElement>(`[data-trace-step="${step}"]`) ?? row;
    disclosure.current = { key, step, offset: Math.max(0, anchor.getBoundingClientRect().top - el.getBoundingClientRect().top) };
    restoring.current = true;
  }, []);
  const toggleActivityRow = useCallback((activity: Activity, open: boolean) => {
    if (!open) rememberDisclosure(`activity-${activity.disclosureKey ?? activity.key}`);
    toggleActivity(activity, open);
  }, [rememberDisclosure, toggleActivity]);
  const toggleRow = useCallback((key: number) => {
    const el = viewport.current;
    const row = el?.querySelector<HTMLElement>(`[data-message-key="${key}"]`);
    if (row?.dataset.rowKey && row.querySelector('[aria-expanded="true"]')) rememberDisclosure(row.dataset.rowKey);
    toggle(key);
  }, [rememberDisclosure, toggle]);
  useLayoutEffect(() => {
    const saved = disclosure.current;
    if (!saved) return;
    const index = rows.findIndex(row => row.key === saved.key);
    if (index < 0) { disclosure.current = undefined; restoring.current = false; return; }
    const frame = requestAnimationFrame(() => {
      const row = viewport.current?.querySelector<HTMLElement>(`[data-row-key="${saved.key}"]`);
      const anchor = saved.step === undefined ? undefined : row?.querySelector<HTMLElement>(`[data-trace-step="${saved.step}"]`);
      const withinRow = row && anchor ? anchor.getBoundingClientRect().top - row.getBoundingClientRect().top : 0;
      virtuoso.current?.scrollIntoView({ index, align: "start",
        calculateViewLocation: ({ locationParams }) => ({ ...locationParams, offset: withinRow - saved.offset }),
        done: () => { disclosure.current = undefined; restoring.current = false; },
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [rows, toggled]);
  useLayoutEffect(followBottom, [rows, followBottom]);
  const { earlier, loadEarlier } = context.history;
  // The header owns placement, the virtual list owns the visible row keys.
  const legacyPinky = useContext(LegacyPinkyContext);
  const canJump = useMemo(() => {
    if (earlier.hasMore) return true;
    let count = 0;
    for (const row of rows) {
      const message = messageLink(row, legacyPinky);
      if (message && (++count >= 3 || message.text.length > 2000)) return true;
    }
    return false;
  }, [rows, earlier.hasMore, legacyPinky]);
  function jumpToMessage(key: string) {
    const index = rows.findIndex(row => row.key === key);
    const el = viewport.current;
    if (index < 0 || !el || !virtuoso.current) return;
    const inset = parseFloat(getComputedStyle(el).scrollPaddingTop) || 0;
    initialized.current = true;
    jumping.current = false;
    onFollowingChange(false);
    restoring.current = true;
    virtuoso.current.scrollIntoView({ index, align: "start",
      calculateViewLocation: ({ locationParams }) => ({ ...locationParams, offset: -inset - 8 }),
      done: () => {
        lastScrollTop.current = el.scrollTop;
        // A short last reply can only align at the end. Keep following it.
        if (restoring.current && el.scrollHeight - el.clientHeight - el.scrollTop < 8) onFollowingChange(true);
        restoring.current = false;
        updateJump();
      },
    });
  }
  return <>{indexSlot && canJump && createPortal(
    <MessageIndex ko={pinky && ko} messages={() => rows.flatMap(row => messageLink(row, legacyPinky) ?? [])}
      onJump={jumpToMessage} earlier={earlier.hasMore ? {
        busy: earlier.status === "loading", paused: earlier.status === "paused",
        error: earlier.status === "error" ? earlier.message : undefined, load: loadEarlier,
      } : undefined} />, indexSlot)}
    <Virtuoso<TranscriptRow, HistoryControls>
    ref={virtuoso}
    scrollerRef={(element) => { viewport.current = element instanceof HTMLElement ? element : null; }}
    style={{ height: "100%" }}
    aria-busy={!positioned}
    data={rows}
    firstItemIndex={firstItemIndex}
    itemSize={rowSize}
    defaultItemHeight={initialItemHeight}
    skipAnimationFrameInResizeObserver
    {...(saved ? { restoreStateFrom: saved.state } : { initialTopMostItemIndex: { index: "LAST" as const, align: "end" as const } })}
    followOutput={false}
    totalListHeightChanged={followBottom}
    atBottomThreshold={80}
    // A short tool row can precede a very tall answer. Reserve rows as well as
    // pixels so that answer is measured before the reader crosses into it.
    minOverscanItemCount={{ top: 6, bottom: 1 }}
    increaseViewportBy={{ top: 300, bottom: 200 }}
    computeItemKey={rowKey}
    components={VIRTUAL_COMPONENTS}
    context={{ ...context, onScrollPosition }}
    itemContent={(_index, row) => <div className="flow-root px-4" data-row-key={row.key}
      data-message-key={row.type === "message" ? row.item.key : row.type === "failure" ? row.failure.key : undefined}>
      {row.timeBreak !== undefined && <PinkyTime time={row.timeBreak} />}
      {row.type === "approval" ? <div ref={setApprovalNode}><ApprovalCard {...row.controls} /></div> : row.type === "working" ? pinky
        ? <PinkyWorking operation={row.operation} />
        : <div className="mb-3 py-2"><WorkingLabel /></div> : row.type === "prompt" ? <UserBubble text={row.text} skills={row.skills} authoredText={row.authoredText} /> : row.type === "failure" ?
        <RunFailureSummary failure={row.failure} open={pinky ? undefined : row.open} toggle={() => toggleRow(row.failure.key)}>
          <div className="font-mono text-xs">
            {taskId ? <ConversationRecord taskId={taskId} row={row.failure} onImageLoad={followBottom} />
              : row.failure.items.map(item => <EventRow key={item.key} item={item} live={false} expanded raw toggle={() => {}} onImageLoad={followBottom} />)}
          </div>
        </RunFailureSummary> : row.type === "activity" ?
        <ActivityTrace activity={row.activity} running={running && row.activity.live} waiting={row.waiting} sourceLog={sourceLog} open={row.open} revision={row.revision ?? 0} taskId={taskId}
          openSteps={toggled} onToggle={toggleActivityRow}
          onStepOpenChange={(key, open) => {
            if (!open) rememberDisclosure(row.key, key);
            toggleStep(key, open);
          }}
          render={item => taskId ? <ConversationRecord taskId={taskId} row={item} onImageLoad={followBottom} />
            : item.type === "message" ? <EventRow item={item.item} live={false} expanded raw toggle={() => {}} onImageLoad={followBottom} /> : null} />
        : row.type === "message" && row.item.kind === "approval_request" && row.approvalDecision ?
          <ApprovalRequest payload={payload(row.item)} full={JSON.stringify(payload(row.item), null, 2)} decision={row.approvalDecision}
            expanded={toggled.has(row.seq)} onToggle={() => toggleRow(row.seq)} />
        : row.type === "message" && row.content && taskId ? <ConversationRecord roomMessage taskId={taskId} row={{ type: "message", key: row.seq, item: row.item, content: row.content }} onImageLoad={followBottom} /> : <div role={row.delivery ? "status" : undefined} aria-label={row.delivery ? "Pending message" : undefined}>
          <EventRow item={row.type === "delivery" ? row.delivery : row.item} live={row.type === "message" && row.item.key === liveKey}
            questionSubmission={row.type === "message" ? row.questionSubmission : undefined}
            expanded={row.type === "message" && toggled.has(row.item.key)} toggle={toggleRow} onImageLoad={followBottom} />
          {row.delivery && delivery && <MessageDelivery {...delivery} inline={!pinky} message={row.delivery} />}
        </div>}
    </div>}
  />
    {positioned && approvalIndex >= 0 && !approvalVisible && <Button variant="floating" className="absolute bottom-[calc(0.75rem+var(--dock-bottom,0px))] left-1/2 -translate-x-1/2"
      onClick={() => virtuoso.current?.scrollIntoView({ index: approvalIndex, align: "center", done: () => viewport.current?.querySelector<HTMLElement>("[data-approval-card]")?.focus({ preventScroll: true }) })}>
      {ko ? "승인 요청 보기" : "View approval request"}
    </Button>}
    {positioned && (approvalIndex < 0 || approvalVisible) && <Tooltip>
      <TooltipTrigger asChild>
        <MessageScrollerButton ref={jumpButton} type="button" variant="floating" size="default"
          aria-label={ko ? "맨 아래로 이동" : "Scroll to bottom"} hidden={!showJump}
          className={cn("data-[direction=end]:bottom-[calc(0.75rem+var(--dock-bottom,0px))] rounded-full after:absolute after:-inset-1 after:rounded-full [&[hidden]]:hidden transition-opacity duration-150 motion-reduce:transition-none",
            scrolling && "pointer-events-none opacity-0 duration-0 focus:pointer-events-auto focus:opacity-100")}
          onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); jumpToBottom(); }} />
      </TooltipTrigger>
      <TooltipContent>{ko ? "맨 아래로 이동" : "Scroll to bottom"}</TooltipContent>
    </Tooltip>}
    {!positioned && <div className="pointer-events-none absolute inset-0 bg-background px-4 pt-[calc(var(--pds-header-height)+var(--pds-space-group))]" data-transcript-loading>
      <ConversationLoading compact={!pinky} />
    </div>}
  </>;
}

export function EventLog({ log, indexSlot, transcript, approval, activeQuestionId, live, blocked = false, initialTask, legacyPinky = false, taskId, worktreePath, delivery, empty, history }: {
  log: LogItem[]; transcript?: ConversationItem[]; approval?: ApprovalControls; activeQuestionId?: string; live: boolean; blocked?: boolean; initialTask?: TaskState; legacyPinky?: boolean; taskId?: string; worktreePath?: string; delivery?: DeliveryControls; empty?: ReactNode;
} & HistoryControls) {
  const chat = useContext(PinkyChatActions);
  const pinky = !!chat;
  const folded = chat?.conversation?.folded;
  const snapshot = chat?.decisions?.query.isSuccess ? chat.decisions.query.data : undefined;
  const foreground = snapshot?.foreground;
  const currentTool = foreground && foreground.runId === chat?.thread?.messageQueue?.runId ? foreground.operation : undefined;
  // A result can reach the transcript before the next activity refresh.
  const workers = snapshot?.jobs.filter(job => !job.prompts.length && !chat?.conversation?.finishedWorkers.has(job.id));
  const worker = workers?.find(job => job.state === "running" && job.operation)
    ?? workers?.find(job => job.state === "running" || job.state === "report" || job.state === "queued");
  const background = worker?.state === "report" || worker?.state === "queued" ? worker.state : worker?.operation;
  // Expansion state survives virtual row unmounting. Activity tracks member keys
  // because a late phase marker can change a group's leading key.
  const following = useRef(true);
  const onFollowingChange = useCallback((value: boolean) => { following.current = value; }, []);
  const [toggled, setToggled] = useUpdateState<Set<number>>(`transcript:${location.hash}:toggled`, () => new Set());
  const [openActivity, setOpenActivity] = useUpdateState<Set<number>>(`transcript:${location.hash}:open`, () => new Set());
  const activityIdentity = useRef<{ taskId?: string; historyFloor?: number }>({ taskId });
  if (activityIdentity.current.taskId !== taskId) activityIdentity.current = { taskId };
  if (activityIdentity.current.historyFloor === undefined && log.length) {
    activityIdentity.current.historyFloor = log[0].key;
  }
  const historyFloor = activityIdentity.current.historyFloor;
  const toggle = useCallback((key: number) => {
    onFollowingChange(false);
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);
  const toggleStep = useCallback((key: number, open: boolean) => {
    onFollowingChange(false);
    setToggled(previous => {
      const next = new Set(previous);
      if (open) next.add(key); else next.delete(key);
      return next;
    });
  }, []);
  const toggleActivity = useCallback((activity: Activity, open: boolean) => {
    onFollowingChange(false);
    setOpenActivity((prev) => {
      const next = new Set(prev);
      const keys = activity.details ? [activity.disclosureKey ?? activity.key] : activity.items.map(item => item.key);
      for (const key of keys) { if (open) next.add(key); else next.delete(key); }
      return next;
    });
  }, []);
  const prompt = initialTask?.prompt.trim() ?? "";
  const skills = initialTask?.skills;
  const authoredText = initialTask?.sessionControl?.authoredPrompt;
  // Show the same date divider on the preview until the event supplies its timestamp.
  const sendingId = pinky ? delivery?.messages.find(message => message.status === "sending")?.id : undefined;
  const sendingTime = useMemo(() => sendingId ? Date.now() : undefined, [sendingId]);
  const transcriptRows = useMemo<TranscriptRow[]>(() => {
    const rows: TranscriptRow[] = [];
    const hasDispatch = log.some((item) => item.kind === "status" &&
      (item.event.payload as { subtype?: string } | null)?.subtype === "dispatch");
    if (history.initial.status === "ready" && !history.earlier.hasMore && !hasDispatch && (prompt || skills?.length)) {
      rows.push({ key: "prompt", seq: 0, type: "prompt", text: legacyPinky ? legacyPinkyCaption(prompt) : prompt, authoredText, skills });
    }
    const messages = new Map(delivery?.messages.map(message => [message.id, message]));
    const seen = new Set<string>();
    const activity = transcriptActivity(log, { running: live, blocked, projected: history.activity,
      // An unsent local preview must not imply that an agent has started work.
      messages: delivery?.waitingForConnection ? delivery.messages.filter(message => message.version !== 0) : delivery?.messages,
      loading: history.initial.status !== "ready" && history.initial.status !== "disabled",
    });
    const source = transcript ?? projectConversation(log, live && (activity === "working" || activity === "output"));
    const questions = new Map<string, Extract<TranscriptRow, { type: "message" }>>();
    let lastTime: number | undefined;
    for (const sourceRow of source) {
      if (pinky && sourceRow.type === "activity") continue;
      const row = sourceRow.type === "activity" && transcript
        ? { ...sourceRow, live: sourceRow.live && live && (activity === "working" || activity === "output"), preview: live ? sourceRow.preview : undefined } : sourceRow;
      if (row.type === "message") {
        const p = payload(row.item);
        const messageId = row.item.kind === "status" && ["followup", "steer", "dispatch"].includes(String(p.subtype)) && typeof p.messageId === "string" ? p.messageId : undefined;
        if (messageId) seen.add(messageId);
        if (folded?.has(row.key)) continue;
        if (row.item.kind === "status" && p.subtype === "answer" && typeof p.requestId === "string" && !("content" in row && row.content)) {
          const question = questions.get(p.requestId);
          if (question) {
            question.questionSubmission = p;
            questions.delete(p.requestId);
            continue;
          }
        }
        if (row.item.kind === "question" && activeQuestionId && p.requestId === activeQuestionId) continue;
        if (!visible(row.item)) continue;
        const time = pinky ? (row.item.kind === "assistant_text" ? row.item.ts : row.item.event.ts) : undefined;
        const timeBreak = pinkyTimeBreak(time, lastTime) ? time : undefined;
        if (time !== undefined) lastTime = time;
        const message = { ...row, timeBreak, key: messageId ? `delivery-${messageId}` : `message-${row.key}`, seq: row.key,
          delivery: messageId ? messages.get(messageId) : undefined };
        rows.push(message);
        if (row.item.kind === "question" && typeof p.requestId === "string") questions.set(p.requestId, message);
      } else if (row.type === "failure") {
        const open = toggled.has(row.key);
        rows.push({ key: `failure-${row.key}`, seq: row.key, type: "failure", failure: row, open });
      } else {
        const open = row.details ? openActivity.has(row.disclosureKey ?? row.key) : row.items.some((item) => openActivity.has(item.key));
        rows.push({ key: activityRowKey(row, historyFloor), seq: row.key, type: "activity", activity: row, waiting: activity === "working", open, revision: "revision" in row ? Number(row.revision) : undefined });
      }
    }
    const pending = [...messages.values()].filter(message => !seen.has(message.id));
    const seq = log.at(-1)?.key ?? 0;
    if (pending.length) {
      // A new optimistic message starts after the current activity.
      for (const row of rows) if (row.type === "activity" && row.activity.live) row.activity = { ...row.activity, live: false };
      for (const message of pending) {
        const timeBreak = message.id === sendingId && pinkyTimeBreak(sendingTime, lastTime) ? sendingTime : undefined;
        rows.push({ key: `delivery-${message.id}`, seq: seq + 1, type: "delivery", delivery: message, timeBreak });
      }
    }
    if (approval) {
      const requestId = approval.request?.requestId;
      const index = rows.map(row => row.type === "message" && row.item.kind === "approval_request" && !row.approvalDecision &&
        requestId !== undefined && payload(row.item).requestId === requestId).lastIndexOf(true);
      const row = rows[index];
      const active = { key: row?.key ?? "pending-approval", seq: row?.seq ?? seq + 1, type: "approval" as const, controls: approval };
      if (index >= 0) rows[index] = active;
      else rows.push(active);
    }
    const traceIsWorking = rows.some(row => row.type === "activity" && row.activity.live);
    const pinkyProgress = pinky && activity === "output" && source.at(-1)?.type === "activity";
    const waiting = activity === "working" || pinkyProgress;
    const preparing = !pinky && delivery?.pendingHint && delivery.messages.some(message => message.status === "sending");
    if ((waiting || worker) && !traceIsWorking && !preparing) {
      let operation = waiting && live ? currentTool : undefined;
      if (pinky && live && waiting && !operation && !transcript) {
        // Legacy clients can still receive raw tool events instead of projected rows.
        const operations = pinkyOperations();
        for (const item of log) if (item.kind !== "assistant_text") operations.observe(item.kind, item.event.payload);
        operation = operations.current();
      }
      rows.push({ key: "working", seq: seq + 2, type: "working", operation: operation ?? background });
    }
    return rows;
  }, [pinky, sendingId, sendingTime, folded, currentTool, worker, background, log, transcript, approval, activeQuestionId, live, blocked, prompt, skills, authoredText, legacyPinky, history.activity, openActivity, toggled, delivery?.messages, delivery?.pendingHint, delivery?.waitingForConnection, historyFloor, history.initial.status, history.earlier.hasMore]);
  const rows = transcriptRows;
  // Initial loading, connection waits, and errors replace only an empty
  // transcript. Keep optimistic messages; a synthetic Working row is not data.
  const initialPending = history.initial.status !== "ready" && history.initial.status !== "disabled";
  const showInitialState = initialPending && !rows.some(row => row.type !== "working");
  return <LegacyPinkyContext.Provider value={legacyPinky}><ImageTaskContext.Provider value={taskId}><ImageWorkspaceContext.Provider value={worktreePath}><ScrollAreaPrimitive.Root data-transcript-root className="relative min-h-0 flex-1 overflow-hidden">
    {/* Following is driven after Virtuoso's measurements, and pauses for Trace
        disclosures. Keep the controller's independent automatic follower off. */}
    <MessageScrollerProvider autoScroll={false} defaultScrollPosition="start" scrollEdgeThreshold={80}>
      <MessageScroller className="dock-scroll">
    {!showInitialState && rows.length > 0 ? <VirtualTranscript indexSlot={indexSlot} rows={rows} running={live} sourceLog={log}
      taskId={taskId} liveKey={live && (!transcript || history.activity === "output") ? log.at(-1)?.key : undefined} toggled={toggled} toggle={toggle} toggleStep={toggleStep} toggleActivity={toggleActivity} following={following} onFollowingChange={onFollowingChange} delivery={delivery} history={history} /> : !showInitialState && empty ?
      <div role="region" aria-label="Session transcript" className="flex h-full flex-col items-center overflow-y-auto px-4 pt-(--pds-header-height)">{empty}</div> :
      <ScrollAreaPrimitive.Viewport aria-label="Session transcript" className="h-full w-full px-4 pb-(--dock-bottom) text-[13px]">
        <HistoryHeader context={{ history }} />
        {history.initial.status === "loading" ? <ConversationLoading compact={!pinky} /> : !initialPending && <div className="mb-1.5 text-faint">
          {log.length ? "No messages in this view." : "No messages yet."}
        </div>}
      </ScrollAreaPrimitive.Viewport>}
      </MessageScroller>
    </MessageScrollerProvider>
    <ScrollBar />
  </ScrollAreaPrimitive.Root></ImageWorkspaceContext.Provider></ImageTaskContext.Provider></LegacyPinkyContext.Provider>;
}
