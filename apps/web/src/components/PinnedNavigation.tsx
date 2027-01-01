import { NavigationSection } from "@/shared/ui/patterns/Navigation";
import { sessionLabel } from "@/lib/task-title";
import { SessionEntry } from "@/design-system/product/SessionEntry";
import { useRef, useState, type DragEvent } from "react";
import type { PinnedGroupProps } from "@/design-system/product/SessionList";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import type { moveTaskPin } from "../task-mutations";
import { DropdownMenuItem } from "@/shared/ui/dropdown-menu";

type Destination = { id: string; placement: "before" | "after" };
export function PinnedNavigation(props: Parameters<typeof PinnedRows>[0]) {
  return props.tasks.length ? <NavigationSection title="Pinned"><PinnedRows {...props} /></NavigationSection> : null;
}

export function PinnedRows({ actions, movePin, busy = false, tasks, allPins, repos, drawer, details, activeId, onNavigate }: PinnedGroupProps & {
  movePin: typeof moveTaskPin; busy?: boolean;
}) {
  const dragging = useRef<string | null>(null);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const clearDrag = () => { dragging.current = null; setDestination(null); };
  const move = async (id: string, target: Destination) => {
    setAnnouncement("");
    if (await movePin(allPins, id, target.id, target.placement)) setAnnouncement("Pinned chat order saved.");
  };
  const dropTarget = (event: DragEvent<HTMLDivElement>, id: string): Destination => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { id, placement: event.clientY < bounds.top + bounds.height / 2 ? "before" : "after" };
  };
  return <>
    <div role="status" className="sr-only">{announcement}</div>
    {tasks.map((task, index) => <div key={task.taskId} data-pinned-task={task.taskId}
      className={cn("relative flex min-w-0 items-center rounded-xl",
        destination?.id === task.taskId && "after:pointer-events-none after:absolute after:inset-x-3 after:h-0.5 after:bg-primary",
        destination?.id === task.taskId && (destination.placement === "before" ? "after:top-0" : "after:bottom-0"))}
      onDragOver={event => {
        if (busy || !dragging.current || dragging.current === task.taskId) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDestination(dropTarget(event, task.taskId));
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDestination(null);
      }}
      onDrop={event => {
        const id = dragging.current;
        if (!id || busy) return;
        event.preventDefault();
        const target = dropTarget(event, task.taskId);
        clearDrag();
        void move(id, target);
      }}>
      <SessionEntry task={task} repos={repos} drawer={drawer} pinnedGroup current={activeId === task.taskId} detail={details.get(task.taskId)}
        actions={actions(task, sessionLabel(task, details.get(task.taskId)), tasks.length > 1 && <>
          <DropdownMenuItem disabled={busy || index === 0} onSelect={() => { void move(task.taskId, { id: tasks[index - 1].taskId, placement: "before" }); }}>
            <ArrowUp />Move up
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy || index === tasks.length - 1} onSelect={() => { void move(task.taskId, { id: tasks[index + 1].taskId, placement: "after" }); }}>
            <ArrowDown />Move down
          </DropdownMenuItem>
        </>)}
        className={tasks.length > 1 ? "cursor-grab" : undefined}
        draggable={tasks.length > 1 && !busy}
        onDragStart={event => {
          dragging.current = task.taskId;
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", task.taskId);
        }}
        onDragEnd={clearDrag}
        onClick={event => onNavigate(task.taskId, event.detail === 0)} />
    </div>)}
  </>;
}
