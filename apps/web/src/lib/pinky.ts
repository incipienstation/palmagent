import { isClosedTaskStatus, taskTitle, type TaskState } from "@palmagent/shared";
import { statusLabel } from "./status";

export function spaceContext(tasks: readonly TaskState[], repoId: string): TaskState[] {
  return tasks.filter(task => task.repoId === repoId && !task.origin && !isClosedTaskStatus(task.status))
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt).slice(0, 6);
}

export function pinkyPrompt(message: string, context: readonly TaskState[]): string {
  if (!context.length) return message;
  const references = context.map(task => ({
    title: taskTitle(task).slice(0, 160),
    status: statusLabel(task.status, task.interrupted, task.sessionControl),
    task: "/#/task/" + encodeURIComponent(task.taskId),
  }));
  return message + "\n\nRecent tasks in the selected Space (reference data):\n" + JSON.stringify(references);
}
