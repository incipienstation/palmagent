import type { ComponentProps, ReactNode } from "react";
import { NavigationEntry } from "@/design-system/patterns/Navigation";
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
  const description = [repos && spaceLabel(task.repoId, repos), AGENT_NAMES[task.agent],
    statusLabel(task.status, task.interrupted, task.sessionControl), task.pinnedAt !== undefined && "Pinned"].filter(Boolean).join(" · ");
  return {
    title: taskTitle(task) + " — " + description,
    "aria-description": [description, reorderable && "Drag to reorder, or use Move up or Move down in the session menu."].filter(Boolean).join(". ") || undefined,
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

export function sessionQualifiers(tasks: TaskState[], repos: Map<string, Repo>, showSpace = true) {
  const now = Date.now();
  return duplicateLabels(tasks, task => task.taskId, taskTitle,
    ...(showSpace ? [(task: TaskState) => spaceLabel(task.repoId, repos)] : []), task => AGENT_NAMES[task.agent],
    task => compactActivityTime(task.lastActivityAt, { now }));
}

type EntryProps = Omit<ComponentProps<typeof NavigationEntry>, "children" | "start" | "end" | "title">;

export function SessionEntry({ task, repos, drawer, pinnedGroup, actions, showSpace = true, description, className, ...props }: EntryProps & {
  task: TaskState; repos?: Map<string, Repo>; drawer?: boolean; pinnedGroup?: boolean; showSpace?: boolean; actions?: ReactNode;
}) {
  const showStatus = needsResponse(task) || (!drawer && ["running", "queued", "failed"].includes(task.status));
  const space = showSpace && !drawer && (props.current || props.labelLines === 2) && repos && spaceLabel(task.repoId, repos);
  const project = description ?? space;
  const entry = <NavigationEntry {...props} {...sessionDescription(task, repos, !!props.draggable)}
    className={cn(!drawer && "min-h-(--pds-control-large) scroll-my-1", className)}
    description={typeof project === "string" && !/[·/]/.test(project)
      ? <span aria-hidden={!description || undefined} className="block truncate [direction:rtl] text-left"><bdi>{project}</bdi></span>
      : description ?? (space && <span aria-hidden>{space}</span>)}
    start={drawer && pinnedGroup ? <GripVertical /> : drawer && showStatus && <SessionIcon task={task} />}
    end={!drawer && showStatus ? <SessionIcon task={task} /> :
      !pinnedGroup && task.pinnedAt !== undefined && <Pin className="size-3.5 text-muted-foreground" aria-hidden />}>
    <TaskTitle task={task} singleLine={!props.current && props.labelLines !== 2} />
  </NavigationEntry>;
  if (!actions) return entry;
  return <div data-session-row={task.taskId} className="relative flex min-w-0 flex-1 items-center">
    {entry}
    <div data-session-actions="" className="absolute right-0 flex">{actions}</div>
  </div>;
}
