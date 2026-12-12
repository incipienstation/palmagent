import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { CircleAlert, Clock3, LoaderCircle, MessageSquare, MessageSquareDot, MessageSquareText } from "lucide-react";
import { compactActivityTime } from "../format";
import { statusLabel, statusTone } from "../lib/status";
import { NavigationLabel } from "./NavigationSection";
import { TaskTitle } from "./TaskTitle";
import { spaceLabel } from "../space-context";
import { duplicateLabels } from "../lib/duplicate-labels";
import { cn } from "../lib/utils";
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
  const tone = statusTone[task.status];
  if (needsResponse(task)) {
    const Icon = task.status === "awaiting_input" ? MessageSquareText : MessageSquareDot;
    return <Icon className={tone} />;
  }
  if (task.status === "running") return <LoaderCircle className={cn(tone, "motion-safe:animate-spin")} />;
  if (task.status === "queued") return <Clock3 className={tone} />;
  if (task.status === "failed") return <CircleAlert className={tone} />;
  return <MessageSquare className="text-muted-foreground" />;
}

export function sessionQualifiers(tasks: TaskState[], repos: Map<string, Repo>) {
  const now = Date.now();
  return duplicateLabels(tasks, task => task.taskId, taskTitle,
    task => spaceLabel(task.repoId, repos), task => AGENT_NAMES[task.agent],
    task => compactActivityTime(task.lastActivityAt, { now }));
}

export function SessionLabel({ task, detail }: { task: TaskState; detail?: string }) {
  return <NavigationLabel detail={detail}><TaskTitle task={task} /></NavigationLabel>;
}
