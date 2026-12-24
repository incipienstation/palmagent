import type { ReactNode } from "react";
import { Check, Pin } from "lucide-react";
import type { TaskState } from "@palmagent/shared";
import { StatusBadge } from "@/components/chips";
import { TaskTitle } from "@/components/TaskTitle";
import { Badge } from "@/components/ui/badge";
import { compactActivityTime } from "@/format";
import { displayStatus, statusLabel } from "@/lib/status";
import { needsResponse } from "@/lib/task-order";
import { cn } from "@/lib/utils";
import { controlState, motion, spacing, typeStyle } from "../tokens/foundations";
import { SessionIcon } from "./SessionEntry";

function TaskMeta({ task, space, detail, hideStatus }: { task: TaskState; space?: string; detail?: string[]; hideStatus?: boolean }) {
  const done = displayStatus(task) === "idle";
  const time = compactActivityTime(task.lastActivityAt);
  return <span className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground", typeStyle.note,
    hideStatus ? "ml-auto max-w-[40%] shrink-0" : "mt-1")}>
    {!hideStatus && <>
      {done ? <span className="inline-flex items-center gap-1.5"><Check aria-hidden className="size-3.5" />Done</span>
        : <StatusBadge status={task.status} interrupted={task.interrupted} sessionControl={task.sessionControl} />}
      <span aria-hidden>·</span>
    </>}
    {space && <span className={cn("min-w-0 truncate", !hideStatus && "flex-1",
      !/[·/]/.test(space) && "[direction:rtl] text-left")} title={space}><bdi>{space}</bdi></span>}
    {!detail?.includes(time) &&
      <time className={cn("shrink-0", space && "@max-[20rem]/task:sr-only")} dateTime={new Date(task.lastActivityAt).toISOString()}>{time}</time>}
  </span>;
}

// Links and menus are siblings of the open button. Even a portalled sheet
// dismissal cannot activate the task or start its swipe gesture.
export function TaskRow({ task, space, detail, compact, hideStatus, onOpen, related, actions }: {
  task: TaskState; space?: string; detail?: string[]; compact?: boolean; hideStatus?: boolean;
  onOpen(): void; related?: ReactNode; actions?: ReactNode;
}) {
  const label = detail ? [...detail, ...(space && !detail.includes(space) ? [space] : [])].join(" · ") : space;
  const attention = compact && !hideStatus && needsResponse(task);
  return <div className="@container/task flex min-w-0 items-center pr-1">
    <button type="button" data-swipe-surface="" onClick={onOpen}
      aria-description={hideStatus ? statusLabel(task.status, task.interrupted, task.sessionControl) : undefined}
      className={cn("min-h-(--pds-touch) min-w-0 flex-1 pl-(--pds-space-group) pr-2 text-left transition-colors hover:bg-accent active:bg-accent",
        controlState.inset, motion.feedback, spacing.compact,
        compact ? ["flex items-center", typeStyle.list] : hideStatus ? "flex items-center" : "block py-(--pds-space-compact)",
        compact && label && "@max-[18rem]/task:grid @max-[18rem]/task:grid-cols-[minmax(0,1fr)_auto] @max-[18rem]/task:gap-y-0 @max-[18rem]/task:py-1")}>
      <span className={cn("min-w-0 truncate text-strong", compact && "py-1", !compact && "flex items-center gap-2 text-base font-medium")}>
        {!compact && task.pinnedAt !== undefined && <Pin className="size-4 shrink-0 text-muted-foreground" role="img" aria-label="Pinned" />}
        <span className="truncate"><TaskTitle task={task} singleLine /></span>
      </span>
      {compact ? <>
        {label && <span className={cn(typeStyle.note, "ml-auto max-w-[40%] shrink-0 truncate text-left text-muted-foreground",
          !/[·/]/.test(label) && "[direction:rtl]", attention && "max-w-[30%]",
          "@max-[18rem]/task:row-start-2 @max-[18rem]/task:ml-0 @max-[18rem]/task:max-w-full")} title={label}><bdi>{label}</bdi></span>}
        {attention && <span className={cn("inline-flex shrink-0", label ? "@max-[18rem]/task:row-span-2 @max-[18rem]/task:col-start-2" : "ml-auto")}>
          <span aria-hidden className="inline-flex @min-[22rem]/task:hidden [&>svg]:size-4"><SessionIcon task={task} /></span>
          <Badge variant={task.status === "awaiting_input" ? "input" : "attention"} className="@max-[22rem]/task:sr-only">
            {statusLabel(task.status)}
          </Badge>
        </span>}
      </> : <TaskMeta task={task} space={label} detail={detail} hideStatus={hideStatus} />}
    </button>
    {!compact && related && <div className="shrink-0 px-1 text-xs">{related}</div>}
    {actions}
  </div>;
}
