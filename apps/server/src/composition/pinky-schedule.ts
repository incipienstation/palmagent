import { applicationRequest } from "../platform/ipc/application-runtime.js";
import type { ResourceScope } from "../kernel/resource-scope.js";
import type { Hub } from "../platform/events/hub.js";
import type { TaskService } from "../modules/tasks/application/use-cases/task-service.js";
import type { createPinkyConversations } from "./pinky.js";

// Use one deadline per source. A delayed review must never hold up reminders.
export function schedulePinky(source: TaskService, hub: Hub, pinky: ReturnType<typeof createPinkyConversations>, resources: ResourceScope, projectApi?: { taskApiDir: string }) {
  const { memory, service, workers } = pinky;
  let closed = false;
  const timeout = (at: number, callback: () => void) =>
    setTimeout(callback, Math.max(0, Math.min(2_147_483_647, at - Date.now()))).unref();

  for (const room of [source, service]) {
    const api = room === source ? projectApi : pinky.api;
    const delivery = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    async function waitForDeadline(owner: { taskApiDir: string }) {
      try {
        const result = await applicationRequest(owner, "/v1/reminders/due", "GET", undefined, {
          signal: delivery.signal, timeoutMs: 0,
        });
        if (result.status !== 200) throw new Error("Reminder deadline unavailable");
        deliver();
      } catch { if (!closed) retry(); }
    }
    function schedule() {
      clearTimeout(timer);
      if (closed) return;
      if (api) { void waitForDeadline(api); return; }
      try {
        const at = room.nextPinkyReminder();
        if (at !== null) timer = timeout(at, deliver);
      } catch { retry(); }
    }
    function retry() {
      console.error("Could not reconcile Pinky reminders");
      timer = timeout(Date.now() + 30_000, deliver);
    }
    function deliver() {
      if (closed) return;
      try { room.deliverPinkyReminders(Date.now()); schedule(); }
      catch { retry(); }
    }
    if (!api) room.remindersChanged = schedule;
    resources.onStop(() => { room.remindersChanged = undefined; delivery.abort(); clearTimeout(timer); });
    schedule();
  }

  let review: NodeJS.Timeout | undefined;
  let queued = false;
  let enabled = false;
  function changed() {
    if (closed || !enabled || queued) return;
    queued = true;
    clearTimeout(review);
    review = timeout(Date.now() + 500, check);
  }
  function configure() {
    enabled = memory.preference().enabled === true;
    if (enabled) changed();
    else { queued = false; clearTimeout(review); }
  }
  function check() {
    queued = false;
    if (closed || !enabled) return;
    const now = Date.now();
    void memory.tick(now).then(() => {
      if (closed || !enabled || queued) return;
      const next = memory.nextReview(now);
      if (next !== undefined) review = timeout(next, check);
    }).catch(() => {
      if (!closed && enabled && !queued) review = timeout(Date.now() + 30_000, check);
    });
  }
  resources.onStop(() => {
    closed = true;
    clearTimeout(review);
    memory.onChange();
    workers.onChange();
  });
  resources.onStop(hub.onTasks(changed));
  resources.onStop(pinky.hub.onTasks(changed));
  memory.onChange(configure);
  workers.onChange(changed);
  configure();
}
