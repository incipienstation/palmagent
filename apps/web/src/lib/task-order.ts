import { AGENT_NAMES, isActiveTaskStatus, needsTaskAttention, taskTitle, type Repo, type TaskState } from "@palmagent/shared";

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

export function matchesTask(task: TaskState, repos: Map<string, Repo>, needle: string) {
  return !needle || [taskTitle(task), task.prompt, repos.get(task.repoId)?.name, AGENT_NAMES[task.agent]]
    .some(text => text?.toLocaleLowerCase().includes(needle));
}
