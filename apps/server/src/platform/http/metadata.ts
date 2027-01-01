import { request } from "node:http";
import { createInterface } from "node:readline";
import { join } from "node:path";
import type { TaskState } from "@palmagent/shared";
import type { LiveEventStream } from "../../kernel/events.js";
import { privateSocket } from "../ipc/application-runtime.js";

export interface MetadataSource {
  hub: LiveEventStream;
  service: {
    getTask(id: string): TaskState;
    observeAccountLimits(id: string, listener: () => void): () => void;
  };
}

// One connection for the lifetime of the gateway. Only changes in the set of
// visible Tasks can create provider observers, irrespective of browser count.
export function connectMetadata(directory: string, { hub, service }: MetadataSource, version?: string) {
  const socketPath = privateSocket(directory, join(directory, "api.sock"));
  // A lost feed drops its live readers in Go. Allow reconnects to take
  // a fresh snapshot while the route adapter serves the recovery window.
  const lifetime = new AbortController();
  let retry: NodeJS.Timeout | undefined;
  let delay = 250;
  let ready = false;
  const stop = () => {
    clearTimeout(retry);
    lifetime.abort();
  };
  return new Promise<() => void>((resolve, reject) => {
    const open = () => {
      connect(socketPath, { hub, service }, version, lifetime.signal, () => {
        ready = true;
        delay = 250;
        resolve(stop);
      }, () => {
        if (lifetime.signal.aborted) return;
        if (!ready) return reject(new Error("Task metadata channel unavailable"));
        if (delay === 250) console.error("Task metadata channel disconnected, reconnecting");
        retry = setTimeout(open, delay).unref();
        delay = Math.min(10_000, 2 * delay);
      });
    };
    open();
  });
}

function connect(socketPath: string, { hub, service }: MetadataSource, version: string | undefined,
  signal: AbortSignal, ready: () => void, disconnected: () => void) {
  const req = request({ socketPath, signal, method: "POST", path: "/v1/metadata", agent: false });
  const subscriptions = new Map<string, { account?: string; off?: () => void }>();
  const cleanup: (() => void)[] = [];
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    for (const off of cleanup) off();
    for (const sub of subscriptions.values()) sub.off?.();
    subscriptions.clear();
    req.destroy();
  };
  const fail = () => {
    if (closed) return;
    close();
    disconnected();
  };
  const send = (frame: object) => {
    if (closed) return;
    const line = JSON.stringify(frame) + "\n";
    if (req.writableLength + Buffer.byteLength(line) > 64 * 1024 * 1024) return fail();
    req.write(line);
  };
  const observe = (id: string, task?: TaskState) => {
    const current = subscriptions.get(id);
    const account = task && !task.origin ? JSON.stringify([task.agent, task.sessionControl?.home]) : undefined;
    if (current && current.account === account) return;
    current?.off?.();
    // The provider observer invalidates immediately and again when its
    // first read resolves. Fold same-turn invalidations into the initial read.
    let pending = false;
    const changed = () => {
      if (pending) return;
      pending = true;
      setImmediate(() => {
        pending = false;
        if (subscriptions.get(id)?.account === account) send({ type: "read-change", taskLimits: id });
      });
    };
    subscriptions.set(id, { account, off: account ? service.observeAccountLimits(id, changed) : undefined });
    changed();
  };
  req.on("error", fail);
  req.on("close", fail);
  req.on("response", res => {
    res.on("error", fail);
    res.on("close", fail);
    if (res.statusCode !== 200) return fail();
    cleanup.push(hub.onReadChange(send), hub.onUpdates(() => send({ type: "updates" })), hub.onTasks(change => {
      const tasks = change.tasks.filter(task => !task.origin);
      send({ ...change, tasks, version: change.type === "tasks" ? version : undefined });
      try {
        for (const id of subscriptions.keys()) {
          const task = tasks.find(item => item.taskId === id);
          if (task || change.type === "tasks" || change.removed.includes(id)) observe(id, task);
        }
      } catch { fail(); }
    }));
    const lines = createInterface({ input: res });
    lines.on("error", fail);
    lines.on("line", line => {
      try {
        const wanted = new Set<string>(JSON.parse(line));
        for (const [id, sub] of subscriptions) {
          if (wanted.has(id)) continue;
          sub.off?.();
          subscriptions.delete(id);
        }
        for (const id of wanted) {
          if (subscriptions.has(id)) {
            send({ type: "limits-ready", taskLimits: id });
            continue;
          }
          let task;
          try { task = service.getTask(id); } catch { /* removed after snapshot */ }
          observe(id, task);
        }
      } catch { fail(); }
    });
    ready();
  });
  req.flushHeaders();
}
