import type { ReactNode } from "react";
import { Check, Pin } from "lucide-react";
import type { TaskState } from "@palmagent/shared";
import { StatusBadge } from "@/components/chips";
import { TaskTitle } from "@/components/TaskTitle";
import { Badge } from "@/components/ui/badge";
import { compactActivityTime } from "@/format";
import { statusLabel } from "@/lib/status";
import { needsResponse } from "@/lib/task-order";
import { cn } from "@/lib/utils";
import { controlState, motion, spacing, typeStyle } from "../tokens/foundations";
import { SessionIcon } from "./SessionEntry";

function TaskMeta({ task, space }: { task: TaskState; space?: string }) {
  const done = statusLabel(task.status, task.interrupted, task.sessionControl) === "Done";
  return <span className={cn("mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground", typeStyle.note)}>
    {done ? <span className="inline-flex items-center gap-1.5"><Check aria-hidden className="size-3.5" />Done</span>
      : <StatusBadge status={task.status} interrupted={task.interrupted} sessionControl={task.sessionControl} />}
    <span aria-hidden>·</span>
    {space && <span className="min-w-0 flex-1 truncate" title={space}>{space}</span>}
    <time className={cn("shrink-0", space && "@max-[20rem]/task:sr-only")} dateTime={new Date(task.lastActivityAt).toISOString()}>{compactActivityTime(task.lastActivityAt)}</time>
  </span>;
}

// Links and menus are siblings of the open button. Even a portalled sheet
// dismissal cannot activate the task or start its swipe gesture.
export function TaskRow({ task, space, compact, groupedByStatus, onOpen, related, actions }: {
  task: TaskState; space?: string; compact?: boolean; groupedByStatus?: boolean;
  onOpen(): void; related?: ReactNode; actions?: ReactNode;
}) {
  const attention = compact && !groupedByStatus && needsResponse(task);
  return <div className="@container/task flex min-w-0 items-center pr-1">
    <button type="button" data-swipe-surface="" onClick={onOpen}
      className={cn("min-h-(--pds-touch) min-w-0 flex-1 pl-(--pds-space-group) pr-2 text-left transition-colors hover:bg-accent active:bg-accent",
        controlState.inset, motion.feedback, compact ? "flex items-center text-sm @min-[21rem]/task:text-base" : "block py-(--pds-space-row)", spacing.compact)}>
      <span className={cn("min-w-0 truncate text-strong", compact ? "font-normal" : "flex items-center gap-2 text-base font-medium leading-6")}>
        {!compact && task.pinnedAt !== undefined && <Pin className="size-4 shrink-0 text-muted-foreground" role="img" aria-label="Pinned" />}
        <span className="truncate"><TaskTitle task={task} singleLine={compact} /></span>
      </span>
      {compact ? <>
        {space && <span className={cn("ml-auto max-w-[27%] shrink-0 truncate text-muted-foreground", typeStyle.note)} title={space}>{space}</span>}
        {attention && <span className="ml-auto inline-flex shrink-0">
          <span aria-hidden className="inline-flex @min-[22rem]/task:hidden [&>svg]:size-4"><SessionIcon task={task} /></span>
          <Badge variant={task.status === "awaiting_input" ? "input" : "attention"} className="@max-[22rem]/task:sr-only">
            {statusLabel(task.status)}
          </Badge>
        </span>}
      </> : <TaskMeta task={task} space={space} />}
    </button>
    {!compact && related && <div className="shrink-0 px-1 text-xs">{related}</div>}
    {actions}
  </div>;
}
