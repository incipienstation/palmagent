import { PinkyChatActions } from "./pinky/PinkyChatActions";
import { pinkyTimeBreak } from "./pinky/PinkyTime";
import {
  pinkyOperations,
  legacyPinkyCaption,
  type ConversationItem,
  type TaskState,
  type LogItem,
  projectConversation,
} from "@palmagent/shared";
import { useUpdateState } from "@/update-state";
import { useContext, useCallback, useMemo, useRef, type ReactNode } from "react";
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";
import { MessageScroller, MessageScrollerProvider } from "@/shared/ui/message-scroller";
import { ScrollBar } from "@/shared/ui/scroll-area";
import { ImageTaskContext, ImageWorkspaceContext } from "@/components/ImagePreview";
import { type Activity, payload } from "@/transcript";
import type { DeliveryControls } from "@/design-system/product/MessageQueue";
import { transcriptActivity } from "../model/transcript-activity";
import { ConversationLoading } from "@/design-system/product/ConversationLoading";
import type { ApprovalControls } from "@/design-system/product/Decision";
import { LegacyPinkyContext } from "./TranscriptRecords";
import { VirtualTranscript, HistoryHeader, type TranscriptRow, type HistoryControls } from "./VirtualTranscript";

// Filter before virtualization: invisible rows must not create zero-height items.
function visible(item: LogItem): boolean {
  if (item.kind !== "output_image") return true;
  const p = item.event.payload as { mediaType?: string; data?: string };
  if (item.event.kind === "output_image" && ("path" in item.event.payload || "attachmentId" in item.event.payload)) return true;
  return !!p?.data && ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(p.mediaType ?? "");
}

function activityRowKey(activity: Activity, historyFloor?: number): string {
  // Prepending an older page can extend this Activity backward. Keep its row
  // identity on the first event from the initially loaded range; older-only
  // groups use their newest member so subsequent prepends do not remount them.
  if (activity.disclosureKey !== undefined) return `activity-${activity.disclosureKey}`;
  const stableMember = historyFloor === undefined ? undefined
    : activity.items.find((item) => item.key >= historyFloor)?.key ?? activity.items.at(-1)?.key;
  return `activity-${stableMember ?? activity.key}`;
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
  const rows = useMemo<TranscriptRow[]>(() => {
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
