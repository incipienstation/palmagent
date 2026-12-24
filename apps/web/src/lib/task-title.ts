import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { compactActivityTime } from "../format";
import { spaceLabel } from "../space-context";
import { duplicateLabels } from "./duplicate-labels";

export { taskTitle };

export function sessionQualifiers(tasks: TaskState[], repos: Map<string, Repo>, showSpace = true) {
  const now = Date.now();
  return duplicateLabels(tasks, task => task.taskId, taskTitle,
    ...(showSpace ? [(task: TaskState) => spaceLabel(task.repoId, repos)] : []), task => AGENT_NAMES[task.agent],
    task => compactActivityTime(task.lastActivityAt, { now }));
}

export function sessionLabel(task: TaskState, detail?: string[]) {
  const title = taskTitle(task);
  return detail?.length ? [title, ...detail].join(" · ") : title;
}
