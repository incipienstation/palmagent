import { terminalsChanged } from "../terminal-events";
import { api } from "../api";
import { cacheSession } from "../query-lifecycle";
import { observeTaskActivity } from "../task-activity";
import { observeTaskMutation, projectTask, useTaskMutations } from "../task-mutations";
import { clientReadKeys } from "../client-query-keys";
import { refreshClientReads } from "../query-client";
import { applyTaskChanges, reconcileTasks } from "../task-snapshot";
import { updatesChanged } from "../update-events";
import { checkPwaUpdate, hasServerVersionMismatch, observeServerVersion } from "../pwa";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SseFrame, TaskState } from "@palmagent/shared";
import { connectSse, type ConnState } from "./sse";

export type { ConnState };

function observeTask(task: TaskState) {
  observeTaskMutation(task);
  observeTaskActivity(task);
}

export interface Inbox {
  tasks: TaskState[];
  conn: ConnState;
  loading: boolean;
  error: string;
  refreshing: boolean;
  refresh: () => Promise<boolean>;
}

export async function refreshCollection(inbox: Inbox, refreshSpaces: () => Promise<unknown>) {
  const [tasks, spaces] = await Promise.all([inbox.refresh(), refreshSpaces().then(() => true, () => false)]);
  return tasks && spaces;
}

let visiting: Promise<unknown> | undefined;
function visitForUpdates() {
  if (document.visibilityState === "hidden" || hasServerVersionMismatch()) return;
  visiting ??= api.updateSettings.action({ action: "visit" })
    .then(() => updatesChanged()).catch(() => {}).finally(() => { visiting = undefined; });
}

// The inbox needs fresh task snapshots, including after mobile reconnects.
// The selected session owns the scoped chat event stream.
export function useInbox(): Inbox {
  const mutations = useTaskMutations();
  const [tasks, setTasks] = useState<TaskState[]>([]);
  const snapshot = useRef<TaskState[]>([]);
  const [conn, setConn] = useState<ConnState>("connecting");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const received = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef<Promise<boolean> | null>(null);

  // Only a full snapshot can finish the initial load or clear a failed refresh.
  const acceptSnapshot = useCallback((incoming: TaskState[]) => {
    incoming.forEach(observeTask);
    snapshot.current = reconcileTasks(snapshot.current, incoming);
    setTasks(snapshot.current);
    received.current = true;
    setLoading(false);
    setError("");
  }, []);

  useEffect(() => {
    let seenSnapshot = false;
    let recoverReads = false;
    const refresh = (queryKey: readonly unknown[]) => {
      void refreshClientReads(queryKey);
    };
    const refreshReads = () => {
      refresh(clientReadKeys.repos());
      refresh(clientReadKeys.usage());
      refresh(clientReadKeys.routines());
      refresh(clientReadKeys.routineRunsAll());
      terminalsChanged();
    };
    const connection = connectSse(
      "/api/stream?snapshots=1&taskChanges=1",
      (e) => {
        let frame: SseFrame;
        try {
          frame = JSON.parse(e.data) as SseFrame;
        } catch {
          return;
        }
        if (frame.type === "tasks") {
          observeServerVersion(frame.version);
          // The first snapshot identifies the server after each reconnect.
          // Sending the visit at EventSource open can race a version change.
          if (!seenSnapshot || recoverReads) visitForUpdates();
          acceptSnapshot(frame.tasks);
          if (recoverReads) refreshReads();
          else if (!seenSnapshot) {
            refresh(clientReadKeys.routines());
            refresh(clientReadKeys.routineRunsAll());
            terminalsChanged();
          }
          seenSnapshot = true;
          recoverReads = false;
        }
        if (frame.type === "task-changes") {
          frame.tasks.forEach(observeTask);
          snapshot.current = applyTaskChanges(snapshot.current, frame);
          setTasks(snapshot.current);
        }
        if (frame.type === "read-change") {
          if (frame.terminals) terminalsChanged();
          if (frame.repos) refresh(clientReadKeys.repos());
          if (frame.usage) refresh(clientReadKeys.usage());
          if (frame.routines || frame.routineId) refresh(clientReadKeys.routines());
          if (frame.routineId) refresh(clientReadKeys.routineRunsFor(frame.routineId));
        }
        if (frame.type === "updates") updatesChanged();
      },
      state => {
        if (state === "open") {
          if (document.visibilityState !== "hidden") void checkPwaUpdate();
        } else if (seenSnapshot) recoverReads = true;
        if (!received.current && state === "reconnecting") setError("Could not load tasks. Check your connection.");
        setConn(state);
      },
    );
    return () => connection.close();
  }, [acceptSnapshot]);

  const refresh = () => {
    if (request.current) return request.current;
    const generation = cacheSession();
    const previous = snapshot.current;
    setRefreshing(true);
    request.current = api.listTasks().then(incoming => {
      if (generation !== cacheSession() || snapshot.current !== previous) return false;
      acceptSnapshot(incoming);
      return true;
    }, () => {
      if (generation === cacheSession() && snapshot.current === previous) {
        setError(loading ? "Could not load tasks. Check your connection." : "Could not refresh tasks.");
      }
      return false;
    }).finally(() => {
      request.current = null;
      setRefreshing(false);
    });
    return request.current;
  };

  return { refresh, error, refreshing, tasks: tasks.filter(task => !task.origin && !mutations.get(task.taskId)?.hidden).map(task => projectTask(task, mutations)!), conn, loading };
}
