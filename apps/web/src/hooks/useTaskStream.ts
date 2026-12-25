import { conversationLogItems, mergeConversationChanges, retainedConversation } from "../conversation-history";
import type { ConversationItem, ConversationActivity } from "@palmagent/shared";
import { clientReadKeys } from "../client-query-keys";
import { refreshClientReads } from "../query-client";
import { createFinalReplyObserver, notifyConversation } from "../conversation-notifications";
import { restoredHistory } from "../history-checkpoint";
import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deferActivityEventDetails, type AgentEvent, type SseFrame, type TaskHistoryResponse, type TaskState } from "@palmagent/shared";
import { observeTaskActivity } from "../task-activity";
import { observeTaskMutation, projectTask, useTaskMutations } from "../task-mutations";
import { readUpdateSnapshot, useUpdateSnapshot } from "../update-state";
import { api } from "../api";
import { queryClient, taskHistoryChangesKey, taskHistoryKey, TASK_HISTORY_GC_TIME } from "../task-history-query";
import { connectSse, type ConnState } from "./sse";
import { taskHistoryState, type TaskHistoryControls } from "../task-history-state";

// The first event's durable sequence is the row key. Replacing a growing text
// item preserves every other row's identity for memoized transcript rendering.
export type { LogItem } from "@palmagent/shared";
import { appendHistoryEvent as append, type LogItem } from "@palmagent/shared";
export type { ConnState };

export interface TaskHistoryPage {
  transcript?: ConversationItem[];
  activity?: ConversationActivity;
  items: LogItem[];
  before: number | null;
  cursor: number;
  task?: TaskState;
}
export type TaskHistoryData = InfiniteData<TaskHistoryPage, number | null>;

export interface TaskStream {
  transcript?: ConversationItem[];
  log: LogItem[];
  conn: ConnState;
  history: TaskHistoryControls;
  // The scoped snapshot remains authoritative even if the inbox was suspended.
  task?: TaskState;
}

export function historyLogItems(events: TaskHistoryResponse["events"]): LogItem[] {
  const items: LogItem[] = [];
  for (const row of events) append(items, row.event, row.seq, row.detailsDeferred);
  return items;
}

function pageItems(response: TaskHistoryResponse): TaskHistoryPage {
  return { transcript: response.transcript, activity: response.activity, items: response.transcript ? conversationLogItems(response.transcript) : historyLogItems(response.events), before: response.before, cursor: response.cursor };
}

function compactHistory(data: TaskHistoryData | undefined): TaskHistoryData | undefined {
  if (!data) return;
  return {
    ...data,
    pages: data.pages.map((page) => ({ ...page, items: page.items.map((item) => {
      if (item.kind === "assistant_text" || item.detailsDeferred) return item;
      const compact = deferActivityEventDetails(item.event);
      return compact.detailsDeferred ? { ...item, event: compact.event, detailsDeferred: true } : item;
    }) })),
  };
}

const LIVE_READ_INTERVAL_MS = 50;

export function useTaskStream(taskId: string, enabled = true): TaskStream {
  const queryKey = useMemo(() => taskHistoryKey(taskId), [taskId]);
  const restoredData = useMemo(() => {
    const restored = restoredHistory(readUpdateSnapshot(`history:${taskId}`));
    if (!restored) return undefined;
    return compactHistory(restored);
  }, [taskId]);
  // Reuse paged conversation checkpoints and their reader anchor. A legacy
  // partial event checkpoint remains a placeholder until the first display page
  // supplies an authoritative boundary for the new stream format.
  const needsCompactUpgrade = restoredData?.pages[0]?.before != null &&
    restoredData.pages.some(page => page.transcript === undefined);
  const initialData = needsCompactUpgrade ? undefined : restoredData;
  const history = useInfiniteQuery({
    queryKey,
    enabled,
    queryFn: async ({ pageParam, signal }) => pageItems(await api.taskHistory(taskId, pageParam ?? undefined, "summary", signal, (pageParam === null || !!queryClient.getQueryData<TaskHistoryData>(queryKey)?.pages.at(-1)?.transcript))),
    initialPageParam: null as number | null,
    getPreviousPageParam: (firstPage) => firstPage.before ?? undefined,
    getNextPageParam: () => undefined,
    initialData,
    initialDataUpdatedAt: initialData ? Date.now() : undefined,
    placeholderData: (previousData) => previousData ?? restoredData,
    // Persisted history changes are reconciled from REST against the stream
    // boundary. These defaults stay local to transcript queries.
    staleTime: Infinity,
    gcTime: TASK_HISTORY_GC_TIME,
    retry: false,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  useUpdateSnapshot(`history:${taskId}`, () => queryClient.getQueryData<TaskHistoryData>(queryKey) ?? restoredData);
  const [conn, setConn] = useState<ConnState>("connecting");
  const [streamTask, setStreamTask] = useState<{ taskId: string; task: TaskState }>();
  const loadingOlderRef = useRef<{ taskId: string; settled: Promise<unknown> } | undefined>(undefined);
  const resumeLiveRef = useRef<() => void>(() => {});
  const historyState = taskHistoryState(history, enabled);
  const retryInitial = useCallback(() => {
    if (historyState.initial.status === "error") void history.refetch({ cancelRefetch: false });
  }, [historyState.initial.status, history.refetch]);
  // A new page must re-arm viewport prefetch even if loading and completion
  // notifications were batched and the rendered status stayed idle.
  const loadEarlier = useCallback(() => {
    if (!history.data || !["idle", "error"].includes(historyState.earlier.status) || loadingOlderRef.current?.taskId === taskId) return;
    const loading = { taskId, settled: history.fetchPreviousPage({ cancelRefetch: false }).catch(() => {}) };
    loadingOlderRef.current = loading;
    void loading.settled.finally(() => {
      if (loadingOlderRef.current === loading) {
        loadingOlderRef.current = undefined;
        resumeLiveRef.current();
      }
    });
  }, [history.data, historyState.earlier.status, history.fetchPreviousPage, taskId]);

  const historyReady = !!history.data && !history.isPlaceholderData;
  useEffect(() => {
    if (!enabled || !historyReady) return;
    const currentData = () => queryClient.getQueryData<TaskHistoryData>(queryKey);
    const initial = currentData();
    const projected = initial?.pages.at(-1)?.transcript !== undefined;
    // A just-created task can already contain its first reply when REST wins
    // the race with the scoped stream. Consumers distinguish this from live text.
    const finalReply = createFinalReplyObserver();
    let initialReply = false;
    for (const page of initial?.pages ?? []) {
      for (const item of page.items) initialReply = finalReply(item) || initialReply;
    }
    if (initialReply) notifyConversation(taskId, true);
    let appliedSeq = initial?.pages.at(-1)?.cursor ?? 0;
    let receivedSeq = appliedSeq;
    let catchupTarget = appliedSeq;
    let pendingTask: TaskState | undefined;
    let pendingEvents: Array<{ seq: number; event: AgentEvent; detailsDeferred?: boolean; bytes: number }> = [];
    let pendingBytes = 0;
    let animation = 0;
    let disposed = false;
    let recovering = false;
    let catchupFailures = 0;
    let catchupTimer: ReturnType<typeof setTimeout> | undefined;
    let nextProjectionAt = 0;
    let overflowReconnectRequested = false;
    let connection: ReturnType<typeof connectSse> | undefined;

    const MAX_PENDING_EVENTS = 4096;
    const MAX_PENDING_BYTES = 16 * 1024 * 1024;

    const savedTask = initial?.pages.at(-1)?.task;
    setStreamTask(savedTask ? { taskId, task: savedTask } : undefined);

    const updateLatestPage = (update: (page: TaskHistoryPage) => TaskHistoryPage): boolean => {
      const updated = queryClient.setQueryData<TaskHistoryData>(queryKey, (data) => {
        if (!data?.pages.length) return data;
        const index = data.pages.length - 1;
        const pages = data.pages.slice();
        pages[index] = update(pages[index]);
        return { ...data, pages };
      });
      return !!updated?.pages.length;
    };

    const publish = () => {
      animation = 0;
      if (disposed) return;
      // Pagination may have started after this animation frame was queued.
      if (recovering || loadingOlderRef.current?.taskId === taskId) return;
      const events = pendingEvents.sort((a, b) => a.seq - b.seq);
      pendingEvents = [];
      pendingBytes = 0;
      const task = pendingTask;
      pendingTask = undefined;
      const fresh = events.filter((entry) => entry.seq > appliedSeq);
      if (fresh.length || task) {
        let newReply = false;
        const nextSeq = fresh.reduce((value, entry) => Math.max(value, entry.seq), appliedSeq);
        if (updateLatestPage((page) => {
          const items = fresh.length ? [...page.items] : page.items;
          for (const entry of fresh) {
            append(items, entry.event, entry.seq, entry.detailsDeferred);
            newReply = finalReply(items.at(-1)!) || newReply;
          }
          return { ...page, items, cursor: Math.max(page.cursor, nextSeq), ...(task ? { task } : {}) };
        })) {
          appliedSeq = nextSeq;
          if (newReply) notifyConversation(taskId);
        }
      }
      receivedSeq = Math.max(receivedSeq, appliedSeq);
    };
    const schedule = () => {
      if (!recovering && !animation && loadingOlderRef.current?.taskId !== taskId) animation = requestAnimationFrame(publish);
    };
    resumeLiveRef.current = schedule;

    // A newer edit can replace a transcript row before the notified revision
    // is read. Take the latest committed snapshot, then pin continuation pages
    // to its boundary. Legacy events still replay to the exact stream fence.
    const applyChanges = async (target: number) => {
      let through = projected ? undefined : target;
      let after = appliedSeq;
      let afterKey: number | undefined;
      while (!disposed && (through === undefined || after < through || afterKey !== undefined)) {
        const boundary: number | undefined = through;
        const key = taskHistoryChangesKey(taskId, after, boundary);
        let page;
        try {
          page = await queryClient.fetchQuery({
            queryKey: key,
            queryFn: ({ signal }) => api.taskHistoryChanges(taskId, after, boundary,
              "summary", signal, projected, afterKey),
            staleTime: Number.POSITIVE_INFINITY,
            gcTime: TASK_HISTORY_GC_TIME,
            retry: false,
          });
        } finally {
          queryClient.removeQueries({ queryKey: key, exact: true });
        }
        // InfiniteQuery prepends against the pages captured when its
        // request started. Let that write finish before adding catch-up
        // events, just as we already defer live publication during it.
        while (!disposed && loadingOlderRef.current?.taskId === taskId) {
          await loadingOlderRef.current.settled;
        }
        if (disposed) return;
        if (page.after !== after || !Number.isSafeInteger(page.through) ||
          (through === undefined ? page.through < target : page.through !== through)) {
          throw new Error("History catch-up boundary changed");
        }
        through = page.through;
        catchupTarget = Math.max(catchupTarget, through);
        const nextAfter = page.nextAfter ?? page.through;
        if (nextAfter < after || nextAfter > through || (page.nextAfter !== null && nextAfter === after && (page.nextKey === undefined || page.nextKey <= (afterKey ?? -1)))) {
          throw new Error("Invalid history catch-up cursor");
        }
        if (projected && page.transcript) {
          const safeCursor = page.nextKey === undefined ? nextAfter : Math.max(appliedSeq, nextAfter - 1);
          queryClient.setQueryData<TaskHistoryData>(queryKey, data => mergeConversationChanges(data, page.transcript!, safeCursor, page.activity));
          for (const patch of page.transcript) {
            if (patch.item) for (const item of conversationLogItems([patch.item])) if (finalReply(item)) notifyConversation(taskId);
          }
          appliedSeq = safeCursor;
          receivedSeq = Math.max(receivedSeq, appliedSeq);
          after = nextAfter; afterKey = page.nextKey;
          continue;
        }
        let newReply = false;
        if (!updateLatestPage((historyPage) => {
          const items = page.events.length ? [...historyPage.items] : historyPage.items;
          for (const entry of page.events) {
            append(items, entry.event, entry.seq, entry.detailsDeferred);
            newReply = finalReply(items.at(-1)!) || newReply;
          }
          return { ...historyPage, items, cursor: Math.max(historyPage.cursor, nextAfter) };
        })) throw new Error("History query disappeared during catch-up");
        if (newReply) notifyConversation(taskId);
        appliedSeq = nextAfter;
        receivedSeq = Math.max(receivedSeq, appliedSeq);
        after = nextAfter;
      }
      if (disposed) return;
      if (through === undefined || after < through) throw new Error("History catch-up did not reach its boundary");
    };

    const beginCatchup = async () => {
      if (disposed || recovering || appliedSeq >= catchupTarget) return;
      // Reconnect snapshots can preempt a pending live read.
      if (catchupTimer !== undefined) {
        clearTimeout(catchupTimer);
        catchupTimer = undefined;
      }
      recovering = true;
      if (projected) nextProjectionAt = performance.now() + LIVE_READ_INTERVAL_MS;
      try {
        await applyChanges(catchupTarget);
      } catch {
        if (disposed) return;
        // Keep live frames buffered during backoff. Further notifications can
        // raise the target, but must not trigger a separate retry.
        const delay = Math.min(1000 * 2 ** Math.min(catchupFailures, 4), 10_000);
        catchupFailures++;
        catchupTimer = setTimeout(() => {
          catchupTimer = undefined;
          recovering = false;
          void beginCatchup();
        }, delay);
        return;
      }
      if (disposed) return;
      recovering = false;
      catchupFailures = 0;
      overflowReconnectRequested = false;
      if (appliedSeq < catchupTarget) {
        if (projected) scheduleProjection();
        else void beginCatchup();
      }
      schedule();
    };

    // Fetch immediately after idle. During a burst retain one target and
    // space read starts, including advances received during the previous read.
    const scheduleProjection = () => {
      if (disposed || recovering || catchupTimer !== undefined || appliedSeq >= catchupTarget) return;
      const remaining = nextProjectionAt - performance.now();
      if (remaining <= 0) {
        void beginCatchup();
      } else {
        catchupTimer = setTimeout(() => {
          catchupTimer = undefined;
          void beginCatchup();
        }, remaining);
      }
    };

    connection = connectSse(
      `/api/stream?task=${encodeURIComponent(taskId)}&details=summary${projected ? "&format=transcript" : ""}`,
      (message) => {
        let frame: SseFrame;
        try { frame = JSON.parse(message.data) as SseFrame; } catch { return; }
        if (frame.type === "history-change" && projected && frame.taskId === taskId) {
          if (!Number.isSafeInteger(frame.through) || frame.through <= catchupTarget) return;
          catchupTarget = frame.through;
          scheduleProjection();
          return;
        }
        if (frame.type === "read-change" && frame.taskLimits === taskId) {
          if (document.visibilityState !== "hidden") void refreshClientReads(clientReadKeys.taskLimits(taskId));
          return;
        }
        if (frame.type === "tasks") {
          const mine = frame.tasks.find((entry) => entry.taskId === taskId);
          if (mine) {
            observeTaskMutation(mine);
            observeTaskActivity(mine);
            setStreamTask({ taskId, task: mine });
            if (loadingOlderRef.current?.taskId === taskId) pendingTask = mine;
            else updateLatestPage((page) => ({ ...page, task: mine }));
          }
          if (Number.isSafeInteger(frame.historyThrough) && frame.historyThrough! > appliedSeq) {
            catchupTarget = Math.max(catchupTarget, frame.historyThrough!);
            overflowReconnectRequested = false;
            void beginCatchup();
          }
          return;
        }
        if (frame.type !== "event" || frame.event.taskId !== taskId) return;
        const seq = Number(message.lastEventId);
        if (!Number.isSafeInteger(seq) || seq <= Math.max(appliedSeq, receivedSeq)) return;
        receivedSeq = seq;
        const bytes = JSON.stringify(frame.event).length * 2;
        if (pendingEvents.length >= MAX_PENDING_EVENTS || pendingBytes + bytes > MAX_PENDING_BYTES) {
          pendingEvents = [];
          pendingBytes = 0;
          if (!overflowReconnectRequested) {
            overflowReconnectRequested = true;
            connection?.reconnect();
          }
          return;
        }
        pendingEvents.push({ seq, event: frame.event, detailsDeferred: frame.detailsDeferred, bytes });
        pendingBytes += bytes;
        schedule();
      },
      setConn,
    );
    return () => {
      disposed = true;
      connection?.close();
      if (catchupTimer !== undefined) clearTimeout(catchupTimer);
      cancelAnimationFrame(animation);
      pendingEvents = [];
      pendingBytes = 0;
      pendingTask = undefined;
      resumeLiveRef.current = () => {};
      queryClient.setQueryData<TaskHistoryData>(queryKey, (data) => compactHistory(data));
    };
  }, [taskId, historyReady, queryKey, enabled]);

  // Query placeholders disappear on a failed request. Retain the checkpoint
  // beside the retry control while upgrading an older, partial compact view.
  const displayedData = history.data ?? restoredData;
  const transcript = useMemo(() => retainedConversation(displayedData), [displayedData]);
  const log = useMemo(() => transcript ? conversationLogItems(transcript) : displayedData?.pages.flatMap((page) => page.items) ?? [], [displayedData, transcript]);
  const cachedTask = displayedData?.pages.at(-1)?.task;
  const mutations = useTaskMutations();
  return {
    log,
    transcript,
    conn,
    task: projectTask(streamTask?.taskId === taskId ? streamTask.task : cachedTask, mutations),
    history: { ...historyState, activity: displayedData?.pages.at(-1)?.activity, retryInitial, loadEarlier },
  };
}
