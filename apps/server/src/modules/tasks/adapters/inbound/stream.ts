import { isPinkyThreadId, deferActivityEventDetails, type SseTaskChangesFrame, type TaskState } from "@palmagent/shared";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { StreamQuerySchema } from "@palmagent/shared/requests";
import type { EventRow } from "../../domain/models.js";
import type { z } from "zod";
import type { HttpDependencies } from "./http-dependencies.js";

// Bound pending live output while a client is reading slowly.
// Disconnecting is recoverable: the client catches up through REST on reconnect.
const MAX_PENDING_BYTES = 64 * 1024 * 1024;
const MAX_PENDING_FRAMES = 1024;

// Concurrent clients share the serialization of each global publication.
const changeFrames = new WeakMap<SseTaskChangesFrame, string>();
const legacyFrames = new WeakMap<SseTaskChangesFrame, string>();

export async function sessionStream(c: Context, { goGateway, hub, service, config, shutdown, build, measurements }: HttpDependencies, query: z.output<typeof StreamQuerySchema>) {
  const taskId = query.task || undefined;
  const snapshotsOnly = query.snapshots === "1";
  const owned = goGateway && taskId && !isPinkyThreadId(taskId) && query.format === "transcript" && !snapshotsOnly;
  const historyChange = (through: number) => `data: ${JSON.stringify({ type: "history-change", taskId, through })}\n\n`;
  const idOf = (row: EventRow) => taskId ? row.seq : row.id;
  const frame = (row: EventRow) => {
    if (taskId && query.format === "transcript") return historyChange(row.seq);
    const compact = taskId && query.details === "summary" ? deferActivityEventDetails(row.event) : undefined;
    return `id: ${idOf(row)}\ndata: ${JSON.stringify({ type: "event", event: compact?.event ?? row.event, ...(compact?.detailsDeferred ? { detailsDeferred: true } : {}) })}\n\n`;
  };
  const snapshot = (tasks: TaskState[], historyThrough?: number) => `data: ${JSON.stringify({ type: "tasks", tasks, historyThrough, version: build?.version })}\n\n`;

  const observer = goGateway && c.req.header("X-Palmagent-Observe");
  const initialTasks = taskId ? [service.getTask(taskId)] : observer === "inbox" ? [] : service.listTasks();
  const gatewayHistory = owned && !initialTasks[0].origin;
  const nativeSnapshot = gatewayHistory && observer === "detail" || !taskId && snapshotsOnly && query.taskChanges && observer === "inbox";
  const boundary = nativeSnapshot ? 0 : service.eventCursor(taskId);
  const response = streamSSE(c, async (stream) => {
    const legacyTasks = !taskId && !query.taskChanges ? new Map(initialTasks.map(task => [task.taskId, task])) : undefined;
    let lastTaskSnapshot = taskId ? snapshot(initialTasks) : undefined;
    const firstSnapshot = nativeSnapshot ? "" : snapshot(initialTasks, taskId ? boundary : undefined);
    let pendingBytes = 0;
    const queue: { value: string; finish?: (outcome: "success" | "error") => void }[] = [];
    let wake: (() => void) | undefined;
    let closed = false;
    const enqueue = (value: string, measured = false) => {
      if (closed) return;
      pendingBytes += Buffer.byteLength(value);
      if (queue.length >= MAX_PENDING_FRAMES || pendingBytes > MAX_PENDING_BYTES) { stream.abort(); return; }
      queue.push({ value, finish: measured ? measurements?.beginOperation("event.deliver", queue.length + 1) : undefined });
      wake?.();
    };
    const legacyPinkyIds = !taskId && !snapshotsOnly ? new Set(service.listPinkyThreads().map(task => task.taskId)) : undefined;
    const offEvent = snapshotsOnly || gatewayHistory ? () => {} : hub.onEvent((row) => {
      if ((!taskId ? !legacyPinkyIds?.has(row.event.taskId) : row.event.taskId === taskId) && idOf(row) > boundary) enqueue(frame(row), true);
    });
    const offUpdates = taskId ? () => {} : hub.onUpdates(() => enqueue('data: {"type":"updates"}\n\n'));
    const limitsFrame = `data: ${JSON.stringify({ type: "read-change", taskLimits: taskId })}\n\n`;
    let limitsPending = false;
    const limitsChanged = () => {
      if (limitsPending) return;
      limitsPending = true;
      enqueue(limitsFrame);
    };
    let account = taskId ? JSON.stringify([initialTasks[0].agent, initialTasks[0].sessionControl?.home]) : undefined;
    let offLimits = taskId ? service.observeAccountLimits(taskId, limitsChanged) : () => {};
    const offTasks = hub.onTasks(change => {
      const tasks = taskId ? change.tasks : change.tasks.filter(task => !task.origin);
      if (!taskId && tasks.length !== change.tasks.length) change = { ...change, tasks };
      if (taskId) {
        const task = tasks.find(task => task.taskId === taskId);
        if (!task && change.type === "task-changes" && !change.removed.includes(taskId)) return;
        const next = task ? JSON.stringify([task.agent, task.sessionControl?.home]) : "removed";
        if (next !== account) {
          account = next; offLimits();
          offLimits = task ? service.observeAccountLimits(taskId, limitsChanged) : () => {};
          limitsChanged();
        }
        const selected = task ? [task] : [];
        const serialized = snapshot(selected);
        if (serialized === lastTaskSnapshot) return;
        lastTaskSnapshot = serialized;
        enqueue(serialized);
      } else if (change.type === "task-changes") {
        if (legacyTasks) {
          for (const id of change.removed) legacyTasks.delete(id);
          for (const task of tasks) legacyTasks.set(task.taskId, task);
        }
        const cache = legacyTasks ? legacyFrames : changeFrames;
        let value = cache.get(change);
        if (value === undefined) {
          value = legacyTasks
            ? snapshot([...legacyTasks.values()].sort((a, b) => a.createdAt - b.createdAt))
            : `data: ${JSON.stringify(change)}\n\n`;
          cache.set(change, value);
        }
        enqueue(value);
      } else {
        if (legacyTasks) {
          legacyTasks.clear();
          for (const task of tasks) legacyTasks.set(task.taskId, task);
        }
        enqueue(snapshot(tasks));
      }
    });
    // Share the task connection and revalidate changes missed before subscription.
    if (taskId) limitsChanged();
    const offRead = taskId ? () => {} : hub.onReadChange(change => enqueue(`data: ${JSON.stringify(change)}\n\n`));
    const keepAlive = setInterval(() => enqueue(":keep-alive\n\n"), config.keepAliveMs);
    const abort = () => stream.abort();
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(keepAlive);
      offEvent(); offTasks(); offUpdates(); offRead(); offLimits();
      shutdown?.removeEventListener("abort", abort);
      c.req.raw.signal.removeEventListener("abort", abort);
      queue.length = 0;
      wake?.();
    };
    stream.onAbort(close);
    shutdown?.addEventListener("abort", abort, { once: true });
    c.req.raw.signal.addEventListener("abort", abort, { once: true });
    if (shutdown?.aborted || c.req.raw.signal.aborted) stream.abort();
    try {
      if (closed) return;
      // The gateway reads the initial snapshot after these observers are
      // attached. A comment flushes the response headers even on a quiet inbox.
      await stream.write(nativeSnapshot ? ": observing\n\n" : ": connected\n\n" + firstSnapshot);
      while (!closed) {
        if (!queue.length) { await new Promise<void>((resolve) => { wake = resolve; }); wake = undefined; }
        while (!closed && queue.length) {
          const { value, finish } = queue.shift()!;
          if (value === limitsFrame) limitsPending = false;
          try {
            await stream.write(value);
            finish?.("success");
          } catch (error) {
            finish?.("error");
            throw error;
          }
          pendingBytes -= Buffer.byteLength(value);
        }
      }
    } finally { close(); }
  });
  response.headers.set("cache-control", "no-cache, no-transform");
  response.headers.set("x-accel-buffering", "no");
  if (nativeSnapshot) response.headers.set("X-Palmagent-Snapshot", taskId ? "detail" : "inbox");
  else if (gatewayHistory && taskId) response.headers.set("X-Palmagent-History", boundary + "/" + encodeURIComponent(taskId));
  return response;
}
