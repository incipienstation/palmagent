import type { ComponentProps, ReactNode } from "react";
import { NavigationEntry } from "@/shared/ui/patterns/Navigation";
import { TaskTitle } from "@/components/TaskTitle";
import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { Archive, Ban, Check, CircleStop, CircleAlert, Clock3, GripVertical, LoaderCircle, Pin, MessageSquare, MessageSquareDot, MessageSquareText } from "lucide-react";
import { displayStatus, statusLabel, statusTone } from "@/lib/status";
import { spaceLabel } from "@/space-context";
import { cn } from "@/shared/lib/utils";
import { needsResponse } from "@/lib/task-order";

function sessionDescription(task: TaskState, space?: string, detail?: string[], reorderable = false) {
  const context = [space, AGENT_NAMES[task.agent]].filter((value): value is string => !!value);
  const state = [statusLabel(task.status, task.interrupted, task.sessionControl), task.pinnedAt !== undefined && "Pinned"].filter(Boolean);
  // Qualifiers already belong to the button name. Keep the full context in its tooltip.
  const description = [...context.filter(value => !detail?.includes(value)), ...state].join(" · ");
  return {
    title: taskTitle(task) + " — " + [...context, ...state].join(" · "),
    "aria-description": [description, reorderable && "Drag to reorder, or use Move up or Move down in the session menu."].filter(Boolean).join(". "),
  };
}

export function SessionDetail({ label, className, hiddenFromName }: { label: string; className?: string; hiddenFromName?: boolean }) {
  return <span aria-hidden={hiddenFromName} title={label} className={cn("block min-w-0 truncate text-left",
    !/[·/]/.test(label) && "[direction:rtl]", className)}><bdi>{label}</bdi></span>;
}

export function SessionIcon({ task }: { task: TaskState }) {
  const tone = statusTone[task.status];
  if (needsResponse(task)) {
    const Icon = task.status === "awaiting_input" ? MessageSquareText : MessageSquareDot;
    return <Icon className={tone} />;
  }
  const status = displayStatus(task);
  if (status === "idle") return <Check className="text-muted-foreground" />;
  if (status === "stopped") return <CircleStop className="text-muted-foreground" />;
  if (status === "cancelled") return <Ban className="text-muted-foreground" />;
  if (status === "archived") return <Archive className="text-muted-foreground" />;
  if (status === "running") return <LoaderCircle className={cn(tone, "motion-safe:animate-spin")} />;
  if (status === "queued") return <Clock3 className={tone} />;
  if (status === "failed") return <CircleAlert className={tone} />;
  return <MessageSquare className="text-muted-foreground" />;
}

type EntryProps = Omit<ComponentProps<typeof NavigationEntry>, "children" | "start" | "end" | "title" | "description">;

export function SessionEntry({ task, repos, drawer, pinnedGroup, actions, leadingStatus, showSpace = true, detail, className, ...props }: EntryProps & {
  task: TaskState; repos?: Map<string, Repo>; drawer?: boolean; leadingStatus?: boolean; pinnedGroup?: boolean; showSpace?: boolean; detail?: string[]; actions?: ReactNode;
}) {
  const showStatus = needsResponse(task) || (!drawer && ["running", "queued", "failed"].includes(task.status));
  const space = repos && spaceLabel(task.repoId, repos);
  const project = detail?.join(" · ") ?? (showSpace && !drawer && (props.current || props.labelLines === 2) && space);
  const entry = <NavigationEntry {...props} {...sessionDescription(task, space, detail, !!props.draggable)}
    className={cn(leadingStatus && "[--pds-item-gap:var(--pds-space-related)]", !drawer && "min-h-(--pds-control-large) scroll-my-1", className)}
    description={project && <SessionDetail label={project} hiddenFromName={!detail || undefined} />}
    start={drawer && pinnedGroup ? <GripVertical /> : (leadingStatus || drawer && showStatus) && <SessionIcon task={task} />}
    end={!drawer && !leadingStatus && showStatus ? <SessionIcon task={task} /> :
      !pinnedGroup && task.pinnedAt !== undefined && <Pin className="size-3.5 text-muted-foreground" aria-hidden />}>
    <TaskTitle task={task} singleLine={!props.current && props.labelLines !== 2} />
  </NavigationEntry>;
  if (!actions) return entry;
  return <div data-session-row={task.taskId} className="relative flex min-w-0 flex-1 items-center">
    {entry}
    <div data-session-actions="" className="absolute right-0 flex">{actions}</div>
  </div>;
}
