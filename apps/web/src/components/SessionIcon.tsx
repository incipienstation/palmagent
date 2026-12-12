import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { CircleAlert, Clock3, LoaderCircle, MessageSquare, MessageSquareDot } from "lucide-react";
import { statusLabel } from "../lib/status";
import { needsResponse } from "../lib/task-order";

export function sessionDescription(task: TaskState, repos: Map<string, Repo> | undefined, reorderable = false) {
  const description = repos && [repos.get(task.repoId)?.name, AGENT_NAMES[task.agent],
    statusLabel(task.status, task.interrupted, task.sessionControl), task.pinnedAt !== undefined && "Pinned"].filter(Boolean).join(" · ");
  return {
    title: description && taskTitle(task) + " — " + description,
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
