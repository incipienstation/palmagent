import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { CircleAlert, Clock3, LoaderCircle, MessageSquare, MessageSquareDot } from "lucide-react";
import { compactActivityTime } from "../format";
import { statusLabel } from "../lib/status";
import { NavigationLabel } from "./NavigationSection";
import { TaskTitle } from "./TaskTitle";
import { spaceQualifier } from "../space-context";
import { needsResponse } from "../lib/task-order";

export function sessionDescription(task: TaskState, repos: Map<string, Repo>, reorderable = false) {
  const description = [repos.get(task.repoId)?.name, AGENT_NAMES[task.agent],
    statusLabel(task.status, task.interrupted, task.sessionControl), task.pinnedAt !== undefined && "Pinned"].filter(Boolean).join(" · ");
  return {
    title: taskTitle(task) + " — " + description,
    "aria-description": [description, reorderable && "Drag to reorder, or use the reorder menu."].filter(Boolean).join(". ") || undefined,
  };
}

export function SessionIcon({ task }: { task: TaskState }) {
  if (needsResponse(task)) return <MessageSquareDot className="text-amber" />;
  if (task.status === "running") return <LoaderCircle className="text-primary motion-safe:animate-spin" />;
  if (task.status === "queued") return <Clock3 className="text-muted-foreground" />;
  if (task.status === "failed") return <CircleAlert className="text-destructive" />;
  return <MessageSquare className="text-muted-foreground" />;
}

function sessionGroups(tasks: TaskState[], key: (task: TaskState) => string) {
  const groups = new Map<string, TaskState[]>();
  for (const task of tasks) {
    const label = key(task);
    const group = groups.get(label);
    if (group) group.push(task);
    else groups.set(label, [task]);
  }
  return groups;
}

// Refine only collisions, keeping unique titles on a single line.
export function sessionQualifiers(tasks: TaskState[], repos: Map<string, Repo>) {
  const details = new Map<string, string>();
  const now = Date.now();
  const space = (task: TaskState) => {
    const repo = repos.get(task.repoId);
    return repo ? spaceQualifier(repo, repos) ?? repo.name : "Unavailable Space";
  };
  const agent = (task: TaskState) => AGENT_NAMES[task.agent];
  const activity = (task: TaskState) => compactActivityTime(task.lastActivityAt, { now });
  let groups = sessionGroups(tasks, task => taskTitle(task).toLocaleLowerCase());
  for (const label of [space, agent, activity, (task: TaskState) => task.taskId.slice(-6)]) {
    const collisions = [];
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      for (const task of group) {
        const previous = details.get(task.taskId);
        details.set(task.taskId, previous ? label(task) + " · " + previous : label(task));
        collisions.push(task);
      }
    }
    if (!collisions.length) break;
    groups = sessionGroups(collisions, task => taskTitle(task).toLocaleLowerCase() + "\n" + details.get(task.taskId));
  }
  return details;
}

export function SessionLabel({ task, detail }: { task: TaskState; detail?: string }) {
  return <NavigationLabel detail={detail}><TaskTitle task={task} /></NavigationLabel>;
}
