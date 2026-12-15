import { usePinkyLanguage } from "../pinky-language";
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
  const language = usePinkyLanguage();
  const korean = language === "ko";
  const currentId = task.sessionControl?.accountId ?? "local-" + task.agent;
  const [previousAccountId] = useState(currentId);
  const [agent, setAgent] = useState(task.agent);
  const [selectedId, selectId] = useState<string | undefined>(currentId);
  const accounts = useTaskAccounts();
  const account = accounts.data && taskAccount(accounts.data, agent, task.repoId, selectedId);
  const { switchPinkyAccount } = useTaskOperations(task.taskId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const unavailable = currentId !== previousAccountId ? (korean ? "계정이 변경됐어요. 선택 창을 다시 열어 주세요." : "The account changed. Reopen the picker.")
    : pinkySwitchUnavailable(task, language);
  async function save() {
    if (!account || saving || unavailable || account.id === currentId) return;
    setSaving(true);
    try {
      await switchPinkyAccount({ agent, accountId: account.id, previousAccountId });
      toast({ title: korean ? `${AGENT_NAMES[agent]} · ${account.name} 계정으로 변경했어요` : "Switched to " + AGENT_NAMES[agent] + " · " + account.name });
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : (korean ? "계정을 변경하지 못했어요." : "Couldn’t switch account.")); setSaving(false); }
  }
  return <Sheet open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <SheetContent onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}>
      <SheetHeader><SheetTitle>{korean ? "코딩 에이전트 및 계정" : "Coding agent & account"}</SheetTitle>
        <SheetDescription>{korean ? "다음 메시지부터 선택한 계정에서 새 세션을 시작해요. 이 대화의 최근 메시지도 함께 전달돼요." : "The next message starts a fresh session with the selected account and includes recent text from this chat."}</SheetDescription>
      </SheetHeader>
      <SheetBody className="flex flex-col items-start gap-3">
        <TaskAccountPicker settings={accounts.data} agent={agent} account={account} repoId={task.repoId} selectedId={selectedId}
          disabled={saving} onChoose={(next, id) => { setAgent(next); selectId(id); setError(""); }} />
        {agent !== task.agent && <p className="text-sm text-muted-foreground">{korean ? `${AGENT_NAMES[agent]}의 기본 모델과 ‘${permissionLabel(agent, DEFAULT_PERMISSION[agent], language)}’ 권한을 사용해요.` : `${AGENT_NAMES[agent]} will use its default model and ${permissionLabel(agent, DEFAULT_PERMISSION[agent])} permissions.`}</p>}
        {accounts.isError && <Button variant="outline" onClick={() => void accounts.refetch()}>{korean ? "계정 다시 불러오기" : "Retry loading accounts"}</Button>}
        {unavailable && <p role="status">{unavailable}</p>}
        {error && <Alert variant="destructive">{error}</Alert>}
        <Button disabled={saving || !!unavailable || !account || account.id === currentId} onClick={() => void save()}>{korean ? "이 대화에 적용" : "Switch for this chat"}</Button>
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
