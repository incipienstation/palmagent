import type { FocusReturn } from "@/design-system/patterns/FocusReturn";
import { useUpdateState } from "@/update-state";
import type { TaskState } from "@palmagent/shared";
import { RenameTaskSchema } from "@palmagent/shared/requests";
import { Archive, MoreVertical, Pencil, Pin, PinOff } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";

import { IconButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RenameDialog } from "@/components/RenameDialog";
import { ArchiveTaskDialog } from "@/components/ArchiveTaskDialog";
import { canArchiveTask } from "@/lib/task-order";
import { taskTitle } from "@/lib/task-title";

type Change = { title: string } | { pinnedAt: number | null } | { hidden: true };
type Commands = {
  commit: (id: string, patch: Change) => void;
  pending?: boolean;
  draft?: string;
  discardDraft?: () => void;
};

// Keep the menu and dialog as sibling overlays. Navigation and detail can
// display the same task simultaneously, each with its own editor trigger.
export function SessionMenu({ task, navigation = false, commit, pending, draft, discardDraft, children, lifecycle,
  label = "Task actions", renameDisabled = false, triggerRef, notification, deferMount = false, restoreFocus = true }: Commands & {
  task: TaskState;
  navigation?: boolean;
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
  const notificationId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const openingEditor = useRef(false);
  const shouldRestoreFocus = useRef(restoreFocus);
  shouldRestoreFocus.current = restoreFocus;
  const [menu, setMenu] = useState<"dormant" | "closed" | "open">(deferMount ? "dormant" : "closed");
  const firstKeyboardOpen = useRef(false);
  const [initialTitle, setInitialTitle] = useUpdateState<string | null>(`${navigation ? "navigation:" : ""}rename:${task.taskId}:open`, null);
  function openFirstMenu(keyboard: boolean) {
    firstKeyboardOpen.current = keyboard;
    setMenu("open");
  }
  const triggerProps = {
    ref: (node: HTMLButtonElement | null) => { trigger.current = node; if (triggerRef) triggerRef.current = node; },
    className: navigation ? "relative size-(--pds-control-large) text-muted-foreground hover:text-foreground [&_svg]:size-(--pds-icon-inline)"
      : "relative text-muted-foreground hover:text-foreground",
    "aria-label": label, "aria-describedby": notification ? notificationId : undefined,
  };
  const icon = <><MoreVertical />{notification && <>
    <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />
    <span id={notificationId} className="sr-only">{notification}</span>
  </>}</>;
  return (
    <>
      {menu === "dormant" ? <IconButton {...triggerProps} aria-haspopup="menu" aria-expanded={false}
        onPointerDown={event => {
          if (!navigation && event.button === 0 && !event.ctrlKey) {
            event.preventDefault();
            openFirstMenu(false);
          }
        }}
        onClick={event => { if (event.detail === 0 || navigation && !event.ctrlKey) openFirstMenu(event.detail === 0); }}
        onKeyDown={event => {
          if (["ArrowDown", "Enter", " "].includes(event.key)) {
            event.preventDefault();
            openFirstMenu(true);
          }
        }}>{icon}</IconButton> :
      <DropdownMenu open={menu === "open"} onOpenChange={open => setMenu(open ? "open" : "closed")}>
        {/* Wait for a completed click in navigation so dragging to scroll never opens a menu. */}
        <DropdownMenuTrigger asChild
          onPointerDown={event => { if (navigation && event.button === 0) event.preventDefault(); }}
          onClick={event => { if (navigation && !event.ctrlKey) setMenu(menu === "open" ? "closed" : "open"); }}>
          <IconButton {...triggerProps}>{icon}</IconButton>
        </DropdownMenuTrigger>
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
            {task.status !== "archived" && <DropdownMenuItem disabled={pending} onSelect={() => {
              commit(task.taskId, { pinnedAt: task.pinnedAt === undefined ? Date.now() : null });
            }}>
              {task.pinnedAt === undefined ? <Pin /> : <PinOff />}
              {task.pinnedAt === undefined ? "Pin" : "Unpin"}
            </DropdownMenuItem>}
            <DropdownMenuItem disabled={renameDisabled || pending} onSelect={() => {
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
        commit={commit} draft={draft} discardDraft={discardDraft} initialTitle={initialTitle}
        onClose={() => setInitialTitle(null)}
        returnFocus={trigger}
      />}
    </>
  );
}

function RenameSessionDialog({ taskId, commit, draft, discardDraft, initialTitle, onClose, returnFocus }: Commands & {
  taskId: string;
  initialTitle: string;
  onClose: () => void;
  returnFocus: FocusReturn;
}) {
  const saving = useRef(false);
  const [title, setTitle] = useUpdateState(`rename:${taskId}:title`, draft ?? initialTitle);
  const parsed = RenameTaskSchema.safeParse({ title });
  const valid = parsed.success && parsed.data.title !== initialTitle.trim();
  const fieldError = (!parsed.success && title.trim() ? parsed.error.issues[0]?.message : undefined);

  function save() {
    if (!parsed.success || !valid || saving.current) return;
    saving.current = true;
    onClose();
    // Keep the draft until acknowledgement so a failed rename can be retried.
    commit(taskId, parsed.data);
  }

  const cancel = () => { discardDraft?.(); onClose(); };
  return <RenameDialog initialTitle={initialTitle} entity="Session" title={title} onChange={setTitle} valid={valid} fieldError={fieldError}
    onSave={save} onCancel={cancel} returnFocus={returnFocus} />;
}

export function SessionNavigationActions({ task, qualifier, children, commit, pending, onArchiveCurrent, ...draft }: Commands & {
  task: TaskState;
  children?: ReactNode;
  qualifier?: string;
  onArchiveCurrent?: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const canArchive = !pending && canArchiveTask(task);
  const title = [taskTitle(task), qualifier].filter(Boolean).join(" · ");

  const change: Commands["commit"] = (id, patch) => {
    const button = trigger.current;
    const list = button?.closest("[data-app-navigation]");
    commit(id, patch);
    if ("hidden" in patch && onArchiveCurrent) return onArchiveCurrent();
    // A pin can remount the trigger in another group. A rename can remove
    // the last search result. Restore keyboard focus within this list only.
    if (list && button) requestAnimationFrame(() => {
      if (button.isConnected || !list.isConnected || document.activeElement !== document.body) return;
      const next = list.querySelector<HTMLButtonElement>(`[data-session-row="${CSS.escape(id)}"] [data-session-actions] button`);
      (next ?? list.querySelector<HTMLElement>('[data-navigation-entry][aria-current], input[type="search"]'))?.focus();
    });
  };

  return <>
    <SessionMenu task={task} {...draft} pending={pending} navigation deferMount label={`Session actions for ${title}`}
      commit={change} triggerRef={trigger} restoreFocus={!confirm}
      lifecycle={<DropdownMenuItem disabled={!canArchive} onSelect={() => setConfirm(true)}><Archive />Archive</DropdownMenuItem>}>
      {children}
    </SessionMenu>
    {confirm && <ArchiveTaskDialog subject={title} triggerRef={trigger} disabled={!canArchive}
      onArchive={() => change(task.taskId, { hidden: true })} onClose={() => setConfirm(false)} />}
  </>;
}
