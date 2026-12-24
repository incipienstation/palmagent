import { AGENT_NAMES, isActiveTaskStatus, needsTaskAttention, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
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

export function canArchiveTask(task: TaskState): boolean {
  return !isActiveTaskStatus(task.status) && task.status !== "archived" && canManageSession(task)
    && task.messageQueue?.compaction?.status !== "running";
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

function byStatus(a: TaskState, b: TaskState) {
  return statusOrder.indexOf(displayStatus(a)) - statusOrder.indexOf(displayStatus(b)) || compareTasks(a, b);
}

export function taskSpaceOrder(tasks: TaskState[]) {
  return [...new Set(tasks.slice().sort(byStatus).map(task => task.repoId))];
}

export type TaskSection = {
  key: string; label: string; tasks: TaskState[]; repoId?: string;
  attention?: boolean; statusGroup?: boolean; flat?: boolean; showSpace: boolean; hideStatus: boolean;
};

export function taskSections(tasks: TaskState[], repos: Map<string, Repo>, mode: "desktop" | "space" | "status",
  spaceOrder: string[], filtered: boolean, scoped = false) {
  const { attention, pinned, recent } = groupTasks(tasks, mode === "desktop");
  const sections: TaskSection[] = [];
  if (attention.length) sections.push({ key: "attention", label: "Needs you", tasks: attention.sort(compareTasks),
    attention: true, showSpace: true, hideStatus: filtered });
  if (pinned.length) sections.push({ key: "pinned", label: "Pinned", tasks: pinned.sort(compareTasks),
    showSpace: !scoped, hideStatus: filtered });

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
        statusGroup: true, flat: filtered && !pinned.length, showSpace: !scoped, hideStatus: true });
    } else {
      rows.sort((a, b) => Number(needsResponse(b)) - Number(needsResponse(a)) || byStatus(a, b));
      sections.push({ key: "space:" + key, label: repos.get(key)?.name ?? "Unavailable Space",
        repoId: key, tasks: rows, showSpace: false, hideStatus: filtered });
    }
  }
  return sections;
}

export function matchesTask(task: TaskState, repos: Map<string, Repo>, needle: string) {
  return !needle || [taskTitle(task), task.prompt, repos.get(task.repoId)?.name, AGENT_NAMES[task.agent]]
    .some(text => text?.toLocaleLowerCase().includes(needle));
}
