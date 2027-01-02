import { isActiveTaskStatus, needsTaskAttention, type Repo, type TaskState } from "@palmagent/shared";
import { displayStatus, statusLabels, statusOrder, type DisplayStatus } from "./status";

// Pins follow their saved manual order; the remaining tasks follow recent activity.
export function compareTasks(a: TaskState, b: TaskState): number {
  if (a.pinnedAt !== undefined && b.pinnedAt !== undefined) {
    return a.pinnedAt - b.pinnedAt || a.taskId.localeCompare(b.taskId);
  }
  if (a.pinnedAt !== undefined) return -1;
  if (b.pinnedAt !== undefined) return 1;
  return b.lastActivityAt - a.lastActivityAt;
}

// Match the displayed state: local or disconnected sessions cannot be answered here.
function canManageSession({ sessionControl: control }: TaskState): boolean {
  return !control || control.owner === "palmagent"
    || control.owner === "shared" && control.connection === "connected";
}

export function needsResponse(task: TaskState): boolean {
  return needsTaskAttention(task.status) && canManageSession(task);
}

export function canArchiveTask(task: TaskState, queue = task.messageQueue): boolean {
  return !isActiveTaskStatus(task.status) && task.status !== "archived" && canManageSession(task)
    && queue?.compaction?.status !== "running";
}

export function groupTasks(tasks: TaskState[], prioritizeResponses: boolean) {
  const attention: TaskState[] = [];
  const pinned: TaskState[] = [];
  const recent: TaskState[] = [];
  for (const task of tasks) {
    if (prioritizeResponses && needsResponse(task)) attention.push(task);
    else if (task.pinnedAt !== undefined) pinned.push(task);
    else recent.push(task);
  }
  return { attention, pinned, recent };
}

// Reordering must include pins temporarily displayed in Needs you.
export function orderedPins(pinned: TaskState[], attention: TaskState[]) {
  return pinned.concat(attention.filter(task => task.pinnedAt !== undefined)).sort(compareTasks);
}

function byStatus(a: TaskState, b: TaskState) {
  return statusOrder.indexOf(displayStatus(a)) - statusOrder.indexOf(displayStatus(b)) || compareTasks(a, b);
}

export function taskSpaceOrder(tasks: TaskState[]) {
  return [...new Set(tasks.slice().sort(byStatus).map(task => task.repoId))];
}

type Section = {
  key: string; label: string; tasks: TaskState[]; repoId?: string;
  kind: "attention" | "pinned" | "status" | "flat" | "space";
};

export function taskSections(tasks: TaskState[], repos: Map<string, Repo>, mode: "space" | "status",
  spaceOrder: string[], { filtered, scoped = false, prioritizeResponses = false }: { filtered: boolean; scoped?: boolean; prioritizeResponses?: boolean }) {
  const { attention, pinned, recent } = groupTasks(tasks, prioritizeResponses);
  const sections: Section[] = [];
  if (attention.length) sections.push({ kind: "attention", key: "attention", label: "Needs you", tasks: attention.sort(compareTasks) });
  if (pinned.length) sections.push({ kind: "pinned", key: "pinned", label: "Pinned", tasks: pinned.sort(compareTasks) });

  const groups = new Map<string, TaskState[]>();
  for (const task of recent) {
    const key = mode === "status" ? displayStatus(task) : task.repoId;
    const group = groups.get(key);
    if (group) group.push(task);
    else groups.set(key, [task]);
  }
  const order: readonly string[] = mode === "status" ? statusOrder : spaceOrder;
  for (const [key, rows] of [...groups].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))) {
    if (mode === "status") {
      const label = statusLabels[key as DisplayStatus];
      sections.push({ key: "status:" + (scoped ? key : label), label, tasks: rows.sort(compareTasks),
        kind: filtered && !pinned.length ? "flat" : "status" });
    } else {
      rows.sort((a, b) => Number(needsResponse(b)) - Number(needsResponse(a)) || byStatus(a, b));
      sections.push({ key: "space:" + key, label: repos.get(key)?.name ?? "Unavailable Space",
        kind: "space", repoId: key, tasks: rows });
    }
  }
  return sections.map(section => ({
    ...section,
    showSpace: !scoped && section.kind !== "space",
    hideStatus: filtered || section.kind === "status",
  }));
}

export type TaskSection = ReturnType<typeof taskSections>[number];
