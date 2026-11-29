import { useUpdateState } from "../update-state";
import type { TaskState } from "@palmagent/shared";
import { RenameTaskSchema } from "@palmagent/shared/requests";
import { MoreVertical, Pencil, Pin, PinOff } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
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
    className: "relative", "aria-label": label, "aria-describedby": notification ? notificationId : undefined,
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
        restoreFocus={() => trigger.current?.focus({ preventScroll: true })}
      />}
    </>
  );
}

function RenameSessionDialog({ taskId, initialTitle, onClose, restoreFocus }: {
  taskId: string;
  initialTitle: string;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const [title, setTitle] = useUpdateState(`rename:${taskId}:title`, getRenameDraft(taskId) ?? initialTitle);
  const [viewport, setViewport] = useState<{ top: number; maxHeight: number }>();
  const parsed = RenameTaskSchema.safeParse({ title });
  const valid = parsed.success && parsed.data.title !== initialTitle.trim();
  const fieldError = (!parsed.success && title.trim() ? parsed.error.issues[0]?.message : undefined);

  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return;
    // iOS may resize only the visual viewport when the keyboard opens.
    const update = () => setViewport({ top: visual.offsetTop + visual.height / 2, maxHeight: Math.max(0, visual.height - 32) });
    update();
    visual.addEventListener("resize", update);
    visual.addEventListener("scroll", update);
    return () => {
      visual.removeEventListener("resize", update);
      visual.removeEventListener("scroll", update);
    };
  }, []);

  async function save() {
    if (!parsed.success || !valid || saving.current) return;
    saving.current = true;
    onClose();
    // Keep the draft until acknowledgement so a failed rename can be retried.
    await mutateTask(taskId, parsed.data);
  }

  const cancel = () => { clearRenameDraft(taskId); onClose(); };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving.current) cancel(); }}>
      <DialogContent
        showClose={false}
        aria-describedby={undefined}
        className="flex flex-col overflow-hidden"
        style={viewport}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const input = form.current?.querySelector("input");
          input?.focus({ preventScroll: true });
          if (window.matchMedia("(pointer: fine)").matches) input?.select();
        }}
        onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}
      >
        <DialogHeader><DialogTitle>Rename session</DialogTitle></DialogHeader>
        <form ref={form} className="flex min-h-0 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <DialogBody className="-mx-1 -mb-1" contentClassName="px-1 pb-1"><FieldGroup>
            <Field data-invalid={!!fieldError || undefined}>
              <FieldLabel htmlFor={id}>Session name</FieldLabel>
              <Input
                id={id}
                name="title"
                value={title}
                aria-invalid={!!fieldError || undefined}
                aria-describedby={fieldError ? `${id}-error` : undefined}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
                }}
              />
              {fieldError && <FieldError id={`${id}-error`}>{fieldError}</FieldError>}
            </Field>
          </FieldGroup></DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel}>Cancel</Button>
            <Button type="submit" disabled={!valid}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
