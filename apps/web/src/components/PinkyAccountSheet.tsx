import { useState, type RefObject } from "react";
import { AGENT_NAMES, DEFAULT_PERMISSION, pinkySwitchUnavailable, taskAccount, type TaskState } from "@palmagent/shared";
import { useTaskAccounts } from "../hooks/useTaskAccounts";
import { useTaskOperations } from "../hooks/remote-operations";
import { permissionLabel } from "./AgentSettings";
import { TaskAccountPicker } from "./TaskAccountPicker";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";
import { toast } from "./ui/toaster";

export function PinkyAccountSheet({ task, onClose, trigger }: {
  task: TaskState; onClose: () => void; trigger: RefObject<HTMLButtonElement | null>;
}) {
  const currentId = task.sessionControl?.accountId ?? "local-" + task.agent;
  const [previousAccountId] = useState(currentId);
  const [agent, setAgent] = useState(task.agent);
  const [selectedId, selectId] = useState<string | undefined>(currentId);
  const accounts = useTaskAccounts();
  const account = accounts.data && taskAccount(accounts.data, agent, task.repoId, selectedId);
  const { switchPinkyAccount } = useTaskOperations(task.taskId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const unavailable = currentId !== previousAccountId ? "The account changed. Reopen the picker."
    : pinkySwitchUnavailable(task);
  async function save() {
    if (!account || saving || unavailable || account.id === currentId) return;
    setSaving(true);
    try {
      await switchPinkyAccount({ agent, accountId: account.id, previousAccountId });
      toast({ title: "Switched to " + AGENT_NAMES[agent] + " · " + account.name });
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t switch account."); setSaving(false); }
  }
  return <Sheet open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <SheetContent onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}>
      <SheetHeader><SheetTitle>Coding agent &amp; account</SheetTitle>
        <SheetDescription>The next message starts a fresh session with the selected account and includes recent text from this chat.</SheetDescription>
      </SheetHeader>
      <SheetBody className="flex flex-col items-start gap-3">
        <TaskAccountPicker settings={accounts.data} agent={agent} account={account} repoId={task.repoId} selectedId={selectedId}
          disabled={saving} onChoose={(next, id) => { setAgent(next); selectId(id); setError(""); }} />
        {agent !== task.agent && <p className="text-sm text-muted-foreground">{AGENT_NAMES[agent]} will use its default model and {permissionLabel(agent, DEFAULT_PERMISSION[agent])} permissions.</p>}
        {accounts.isError && <Button variant="outline" onClick={() => void accounts.refetch()}>Retry loading accounts</Button>}
        {unavailable && <p role="status">{unavailable}</p>}
        {error && <Alert variant="destructive">{error}</Alert>}
        <Button disabled={saving || !!unavailable || !account || account.id === currentId} onClick={() => void save()}>Switch for this chat</Button>
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
