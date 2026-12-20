import type { ComponentProps } from "react";
import { NavigationEntry } from "@/components/NavigationSection";
import { TaskTitle } from "@/components/TaskTitle";
import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { CircleAlert, Clock3, GripVertical, LoaderCircle, Pin, MessageSquare, MessageSquareDot, MessageSquareText } from "lucide-react";
import { compactActivityTime } from "@/format";
import { statusLabel, statusTone } from "@/lib/status";
import { spaceLabel } from "@/space-context";
import { duplicateLabels } from "@/lib/duplicate-labels";
import { cn } from "@/lib/utils";
import { needsResponse } from "@/lib/task-order";

function sessionDescription(task: TaskState, repos: Map<string, Repo> | undefined, reorderable = false) {
  const description = [repos?.get(task.repoId)?.name, AGENT_NAMES[task.agent],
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

type EntryProps = Omit<ComponentProps<typeof NavigationEntry>, "children" | "start" | "end" | "title">;

export function SessionEntry({ task, repos, drawer, pinnedGroup, description, className, ...props }: EntryProps & {
  task: TaskState; repos?: Map<string, Repo>; drawer?: boolean; pinnedGroup?: boolean;
}) {
  const showStatus = needsResponse(task) || (!drawer && ["running", "queued", "failed"].includes(task.status));
  const space = !drawer && (props.current || props.labelLines === 2) && repos?.get(task.repoId)?.name;
  return <NavigationEntry {...props} {...sessionDescription(task, repos, !!props.draggable)}
    className={cn(!drawer && "min-h-(--pds-control-large) scroll-my-1", className)}
    description={description ?? (space && <span aria-hidden>{space}</span>)}
    start={drawer && pinnedGroup ? <GripVertical /> : drawer && showStatus && <SessionIcon task={task} />}
    end={!drawer && showStatus ? <SessionIcon task={task} /> :
      !pinnedGroup && task.pinnedAt !== undefined && <Pin className="size-3.5 text-muted-foreground" aria-hidden />}>
    <TaskTitle task={task} singleLine={!props.current && props.labelLines !== 2} />
  </NavigationEntry>;
}
