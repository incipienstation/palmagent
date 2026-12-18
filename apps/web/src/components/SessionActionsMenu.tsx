import type { FocusReturn } from "@/design-system/patterns/FocusReturn";
import { useUpdateState } from "../update-state";
import type { TaskState } from "@palmagent/shared";
import { RenameTaskSchema } from "@palmagent/shared/requests";
import { MoreVertical, Pencil, Pin, PinOff } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";

import { IconButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RenameDialog } from "./RenameDialog";
import { taskTitle } from "@/lib/task-title";
import { mutateTask, useTaskMutations, getRenameDraft, clearRenameDraft } from "../task-mutations";

// Both list and detail use the same editor; optional children are the detail's
// existing lifecycle actions. Keep the menu and dialog as sibling overlays.
export function SessionActionsMenu({ task, children, lifecycle, label = "Task actions", renameDisabled = false, triggerRef, notification, deferMount = false, restoreFocus = true }: {
  task: TaskState;
  children?: ReactNode;
  lifecycle?: ReactNode;
  label?: string;
  notification?: string;
  deferMount?: boolean;
  restoreFocus?: boolean;
  /** Keep read-only menu items available while a task action is pending. */
  renameDisabled?: boolean;
  triggerRef?: { current: HTMLButtonElement | null };
}) {
  const mutations = useTaskMutations();
  const notificationId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const openingEditor = useRef(false);
  const shouldRestoreFocus = useRef(restoreFocus);
  shouldRestoreFocus.current = restoreFocus;
  const [menu, setMenu] = useState<"dormant" | "closed" | "open">(deferMount ? "dormant" : "closed");
  const firstKeyboardOpen = useRef(false);
  const [initialTitle, setInitialTitle] = useUpdateState<string | null>(`rename:${task.taskId}:open`, null);
  function openFirstMenu(keyboard: boolean) {
    firstKeyboardOpen.current = keyboard;
    setMenu("open");
  }
  const triggerProps = {
    ref: (node: HTMLButtonElement | null) => { trigger.current = node; if (triggerRef) triggerRef.current = node; },
    className: "relative text-muted-foreground hover:text-foreground", "aria-label": label, "aria-describedby": notification ? notificationId : undefined,
  };
  const icon = <><MoreVertical />{notification && <>
    <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />
    <span id={notificationId} className="sr-only">{notification}</span>
  </>}</>;
  return (
    <>
      {menu === "dormant" ? <IconButton {...triggerProps} aria-haspopup="menu" aria-expanded={false}
        onPointerDown={event => {
          if (event.button === 0 && !event.ctrlKey) {
            event.preventDefault();
            openFirstMenu(false);
          }
        }}
        onClick={event => { if (event.detail === 0) openFirstMenu(true); }}
        onKeyDown={event => {
          if (["ArrowDown", "Enter", " "].includes(event.key)) {
            event.preventDefault();
            openFirstMenu(true);
          }
        }}>{icon}</IconButton> :
      <DropdownMenu open={menu === "open"} onOpenChange={open => setMenu(open ? "open" : "closed")}>
        <DropdownMenuTrigger asChild><IconButton {...triggerProps}>{icon}</IconButton></DropdownMenuTrigger>
        {/* Remove the closed menu immediately so its exit animation cannot
            restore focus after the editor has already been closed and reopened. */}
        {menu === "open" && <DropdownMenuContent align="end" onFocusCapture={event => {
          // The newly mounted menu did not observe the key that opened it.
          if (firstKeyboardOpen.current) {
            firstKeyboardOpen.current = false;
            if (event.target === event.currentTarget) {
              event.currentTarget.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus({ preventScroll: true });
            }
          }
        }} onCloseAutoFocus={(event) => {
          if (openingEditor.current || !shouldRestoreFocus.current) {
            event.preventDefault();
            openingEditor.current = false;
          }
        }}>
          <DropdownMenuGroup>
            {task.status !== "archived" && <DropdownMenuItem disabled={mutations.get(task.taskId)?.pending} onSelect={() => {
              void mutateTask(task.taskId, { pinnedAt: task.pinnedAt === undefined ? Date.now() : null });
            }}>
              {task.pinnedAt === undefined ? <Pin /> : <PinOff />}
              {task.pinnedAt === undefined ? "Pin" : "Unpin"}
            </DropdownMenuItem>}
            <DropdownMenuItem disabled={renameDisabled || mutations.get(task.taskId)?.pending} onSelect={() => {
              openingEditor.current = true;
              setInitialTitle(taskTitle(task));
            }}>
              <Pencil />
              Rename
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {children && <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>{children}</DropdownMenuGroup>
          </>}
          {lifecycle && <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>{lifecycle}</DropdownMenuGroup>
          </>}
        </DropdownMenuContent>}
      </DropdownMenu>}
      {initialTitle !== null && <RenameSessionDialog
        taskId={task.taskId}
        initialTitle={initialTitle}
        onClose={() => setInitialTitle(null)}
        returnFocus={trigger}
      />}
    </>
  );
}

function RenameSessionDialog({ taskId, initialTitle, onClose, returnFocus }: {
  taskId: string;
  initialTitle: string;
  onClose: () => void;
  returnFocus: FocusReturn;
}) {
  const saving = useRef(false);
  const [title, setTitle] = useUpdateState(`rename:${taskId}:title`, getRenameDraft(taskId) ?? initialTitle);
  const parsed = RenameTaskSchema.safeParse({ title });
  const valid = parsed.success && parsed.data.title !== initialTitle.trim();
  const fieldError = (!parsed.success && title.trim() ? parsed.error.issues[0]?.message : undefined);

  async function save() {
    if (!parsed.success || !valid || saving.current) return;
    saving.current = true;
    onClose();
    // Keep the draft until acknowledgement so a failed rename can be retried.
    await mutateTask(taskId, parsed.data);
  }

  const cancel = () => { clearRenameDraft(taskId); onClose(); };
  return <RenameDialog entity="Session" title={title} onChange={setTitle} valid={valid} fieldError={fieldError}
    onSave={() => void save()} onCancel={cancel} returnFocus={returnFocus} />;
}
