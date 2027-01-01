import { Pending } from "@/shared/ui/spinner";
import { UserBubble } from "./ChatMessage";
import { PinkyChatActions } from "./pinky/PinkyChatActions";
import { PinkyTime } from "./pinky/PinkyTime";
import { usePinkyLanguage } from "@/pinky-language";
import { PinkyWorking } from "./pinky/PinkyWorking";
import {
  type PinkyOperation,
  legacyPinkyCaption,
  type ConversationContentRef,
  type PendingMessage,
  type TaskState,
  type LogItem,
} from "@palmagent/shared";
import { readUpdateSnapshot, useUpdateSnapshot } from "@/update-state";
import {
  useContext,
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type RefObject,
} from "react";
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";
import { Virtuoso, type SizeFunction, type StateSnapshot, type VirtuosoHandle } from "react-virtuoso";
import { Button } from "@/shared/ui/button";
import { JumpToLatest, showLatestButton } from "@/design-system/product/ConversationScroll";
import { MessageScrollerViewport, MessageScrollerContent, useMessageScroller } from "@/shared/ui/message-scroller";
import { cn } from "@/shared/lib/utils";
import { type Activity, type RunFailure, payload } from "@/transcript";
import { MessageDelivery, type DeliveryControls } from "@/design-system/product/MessageQueue";
import { WorkingLabel } from "./WorkingLabel";
import { Feedback } from "@/shared/ui/patterns/Feedback";
import { ConversationLoading } from "@/design-system/product/ConversationLoading";
import { HistoryFeedback } from "@/design-system/product/ConversationFeedback";
import { ActivityTrace } from "./ActivityTrace";
import { ApprovalRequest } from "./ApprovalCard";
import { ApprovalCard, type ApprovalControls } from "@/design-system/product/Decision";
import type { TaskHistoryControls } from "../model/task-history-state";
import { shouldResumeReading } from "@/navigation";
import { createPortal } from "react-dom";
import { MessageIndex, type MessageLink } from "@/design-system/product/MessageIndex";
import { queryClient, taskHistoryKey } from "../model/task-history-query";
import { useHistoryPrefetch } from "../model/useHistoryPrefetch";
import { LegacyPinkyContext, EventRow, RunFailureSummary, ConversationRecord } from "./TranscriptRecords";

export type TranscriptRow = { key: string; seq: number; timeBreak?: number; content?: ConversationContentRef; revision?: number } & (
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

export type HistoryControls = {
  indexSlot?: HTMLElement | null;
  taskId?: string;
  history: TaskHistoryControls;
  onScrollPosition?: (element: HTMLElement) => void;
};

export function HistoryHeader({ context }: { context?: HistoryControls }) {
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
type ReadingPosition = { state: StateSnapshot; following: boolean; first: number };
// A position belongs to the same cached history and expires with it.
const readingPositions = new WeakMap<object, ReadingPosition>();
function cachedHistory(taskId?: string) {
  if (!taskId) return;
  return queryClient.getQueryCache().find({ queryKey: taskHistoryKey(taskId), exact: true });
}

// Keep the existing Radix viewport/scrollbar, with Virtuoso measuring dynamic
// rows inside it. Whole-message page boundaries keep existing row keys stable.
export function VirtualTranscript({ taskId, indexSlot, rows, running, sourceLog, liveKey, toggled, toggle, toggleStep, toggleActivity, following, onFollowingChange, delivery, ...context }: {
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
    setShowJump(shown => jumping.current || (!following.current && showLatestButton(gap, shown)));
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
    {positioned && (approvalIndex < 0 || approvalVisible) && <JumpToLatest viewport={viewport}
      label={ko ? "맨 아래로 이동" : "Scroll to bottom"} visible={showJump} scrolling={scrolling} onJump={jumpToBottom} />}
    {!positioned && <div className="pointer-events-none absolute inset-0 bg-background px-4 pt-[calc(var(--pds-header-height)+var(--pds-space-group))]" data-transcript-loading>
      <ConversationLoading compact={!pinky} />
    </div>}
  </>;
}
