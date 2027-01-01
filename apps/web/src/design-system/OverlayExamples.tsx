import { ActionFeedback } from "@/shared/ui/patterns/Feedback";
import { useRef, useState } from "react";
import { RenameDialog } from "@/components/RenameDialog";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/shared/ui/sheet";
import { Example, Flag } from "./Example";
import { ConfirmDialog } from "@/shared/ui/patterns/ConfirmDialog";

const sessions = ["Review search", "Check mobile layout", "Plan the next release", "Organize notes", "Test keyboard input",
  "Review permissions", "Update examples", "Triage issues", "Prepare screenshots", "Verify links", "Publish documentation"];

export function OverlayExample() {
  const [selected, select] = useState(sessions[0]);
  const [draft, change] = useState(selected);
  return <Example title="Overlay" usage="Choose a session and resize the window. At 768px the sheet moves to the center with your choice intact. Cancel keeps the saved session."
    code={`<Sheet>
  <SheetTrigger>Choose session</SheetTrigger>
  <SheetContent>
    <SheetHeader>
      <SheetTitle>Choose session</SheetTitle>
      <SheetDescription>Pick a conversation to resume.</SheetDescription>
    </SheetHeader>
    <SheetBody><SheetClose>Review search</SheetClose></SheetBody>
    <SheetFooter><SheetClose>Cancel</SheetClose></SheetFooter>
  </SheetContent>
</Sheet>`}
    properties={{ direction: "The bottom sheet centers on wider screens. Left and right panels stay anchored.", onOpenChange: "Reset the draft on open and keep the saved value on cancellation." }}>
    <output className="text-sm">{selected}</output>
    <Sheet onOpenChange={open => { if (open) change(selected); }}>
      <SheetTrigger asChild><Button variant="outline">Choose session</Button></SheetTrigger>
      <SheetContent className="max-w-lg">
        <SheetHeader>
          <SheetTitle>Choose session</SheetTitle>
          <SheetDescription>Pick a conversation to resume.</SheetDescription>
        </SheetHeader>
        <SheetBody>
          {sessions.map(name => <label key={name} className="flex min-h-12 items-center gap-3 py-2">
            <input className="size-4 shrink-0 accent-primary" type="radio" name="session" checked={draft === name} onChange={() => change(name)} />
            {name}
          </label>)}
        </SheetBody>
        <SheetFooter>
          <SheetClose asChild><Button variant="outline">Cancel</Button></SheetClose>
          <SheetClose asChild><Button onClick={() => select(draft)}>Apply</Button></SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  </Example>;
}

export function ConfirmExample() {
  const [fail, setFail] = useState(false);
  const [error, setError] = useState(false);
  const [archived, archive] = useState(false);
  return <Example title="Confirm dialog" usage="Open a destructive action. Keep receives focus first. Simulate a failed request to try again without leaving the dialog."
    controls={<Flag label="Fail first attempt" value={fail} change={setFail} />}
    code={'<ConfirmDialog trigger={trigger} title={`Archive “${subject}”?`}\n  description={consequences} cancel="Keep"\n  confirm="Archive task" destructive onConfirm={archive} />'}
    properties={{ trigger: "Use a visible button or menu item.", destructive: "Emphasize an irreversible action.", busy: "Disable both actions during verification.", onConfirm: "Prevent the default close to display a recoverable error.", returnFocus: "Resolve a replacement trigger when the original has unmounted." }}>
    <output className="text-sm">Review search · {archived ? "Archived" : "Active"}</output>
    <ConfirmDialog trigger={<Button variant="outline" disabled={archived}>Archive task</Button>}
      title="Archive “Review search”?" description="Archiving removes the task from your inbox and deletes its git worktree. You won’t be able to send further turns."
      cancel="Keep" confirm="Archive task" destructive onOpenChange={() => setError(false)}
      onConfirm={event => {
        if (fail && !error) { event.preventDefault(); setError(true); }
        else archive(true);
      }}>
      <ActionFeedback pending={false} error={error && "Couldn’t archive the task. Try again."} />
    </ConfirmDialog>
    {archived && <Button variant="ghost" onClick={() => archive(false)}>Reset example</Button>}
  </Example>;
}

export function FormOverlayExample() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [title, save] = useState(sessions[0]);
  const [draft, edit] = useState<string | null>(null);
  const [fail, setFail] = useState(false);
  const [error, setError] = useState("");
  return <Example title="Form overlay" usage="Rename a session. The editor keeps its draft on validation or save failure. Cancel asks before discarding an edit."
    controls={<Flag label="Fail first save" value={fail} change={setFail} />}
    code={'<EditSheet input={input} returnFocus={trigger} dirty={changed}\n  title="Rename session" action="Save" error={error}\n  onCancel={close} onSubmit={save}>\n  {fields}\n</EditSheet>'}
    properties={{ action: "Label the primary button outside the scrolling fields.", onSubmit: "Handle a valid submit after composition ends. Omit for immediate settings.", disabled: "Keep Cancel available while input is invalid.", error: "Announce the failure alongside the retained draft." }}>
    <output className="text-sm wrap-anywhere">{title}</output>
    <Button ref={trigger} variant="outline" onClick={() => { edit(title); setError(""); }}>Rename session</Button>
    {draft !== null && <RenameDialog initialTitle={title} entity="Session" title={draft} onChange={edit} returnFocus={trigger}
      valid={!!draft.trim() && draft.trim() !== title} fieldError={!draft.trim() ? "Enter a name." : undefined} error={error}
      onCancel={() => edit(null)} onSave={() => {
        if (fail && !error) { setError("Couldn’t save. Try again."); return; }
        save(draft.trim());
        edit(null);
      }} />}
  </Example>;
}

export function FocusExample() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, show] = useState(false);
  const [removed, remove] = useState(false);
  return <Example title="Focus return" usage="Open Space details and choose Remove Space. Press Escape twice. Focus returns to the inner action, then to the original button."
    code={`<Sheet>
  <SheetTrigger id="space-details">Space details</SheetTrigger>
  <SheetContent returnFocus={() => document.getElementById("space-details")}>
    <SheetHeader>
      <SheetTitle>Documentation</SheetTitle>
      <SheetDescription>Connected Space</SheetDescription>
    </SheetHeader>
    <SheetBody>
      <ConfirmDialog trigger={<Button>Remove Space</Button>}
        title="Remove Documentation?" description="The folder will stay on disk."
        cancel="Keep Space" confirm="Remove" onConfirm={() => {}} />
    </SheetBody>
  </SheetContent>
</Sheet>`}
    properties={{ returnFocus: "Provide a ref or a function that finds the current target.", onCloseAutoFocus: "Prevent the default when another overlay takes focus." }}>
    <Button variant="outline" ref={trigger} onClick={() => { remove(false); show(true); }}>Space details</Button>
    <Sheet open={open} onOpenChange={show} autoFocus>
      <SheetContent className="max-w-md" returnFocus={trigger}>
        <SheetHeader>
          <SheetTitle>Documentation</SheetTitle>
          <SheetDescription>Connected Space</SheetDescription>
        </SheetHeader>
        <SheetBody>
          {removed ? <p role="status">Space removed</p> : <ConfirmDialog
            trigger={<Button variant="destructive">Remove Space</Button>}
            title="Remove Documentation?" description="The folder will stay on disk."
            cancel="Keep Space" confirm="Remove Space" destructive onConfirm={() => { remove(true); show(false); }} />}
        </SheetBody>
      </SheetContent>
    </Sheet>
    {removed && <output className="text-sm">Space removed</output>}
  </Example>;
}
