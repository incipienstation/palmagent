import { useState, type RefObject } from "react";
import { Box, ShieldCheck, UserRound } from "lucide-react";
import { AGENT_NAMES, DEFAULT_PERMISSION, pinkySwitchUnavailable, taskAccount, type TaskState } from "@palmagent/shared";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/design-system/patterns/Disclosure";
import { Feedback } from "@/design-system/patterns/Feedback";
import { useReadError } from "@/hooks/useReadError";
import { useTaskAccounts } from "../hooks/useTaskAccounts";
import { useTaskOperations } from "../hooks/remote-operations";
import { DEFAULT_OPTION, modelChoices } from "../model-choices";
import { usePinkyLanguage } from "../pinky-language";
import { usePinkyBrain } from "../pinky-preference";
import { EffortSetting, ModelSetting, PermissionSetting, permissionLabel, type AgentSettingsProps } from "./AgentSettings";
import type { ActivityControls } from "./PinkyActivity";
import { SettingsAction, SettingsCard, SettingsField, SettingsSelectRow, SettingsSwitchRow } from "./SettingsLayout";
import { TaskAccountPicker } from "./TaskAccountPicker";
import { Button } from "./ui/button";
import { SelectItem } from "./ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { toast } from "./ui/toaster";

export function PinkyAccountSheet({ task, trigger, controls, settings, settingsDisabled, description, busy, onClose }: {
  task: TaskState; trigger: RefObject<HTMLButtonElement | null>; controls: ActivityControls;
  settings: AgentSettingsProps; settingsDisabled: boolean; description: string; busy: boolean; onClose(): void;
}) {
  const language = usePinkyLanguage();
  const ko = language === "ko";
  const [brain, selectBrain, selectingBrain, brainError] = usePinkyBrain();
  type Section = "account" | "model" | "permission";
  const [section, setSection] = useState<Section | undefined>(brain === "chat" && task.agent === "antigravity" ? "account" : undefined);
  const [saving, setSaving] = useState(false);
  const activityError = useReadError(controls.query);
  const model = settings.model === DEFAULT_OPTION ? (ko ? "기본값" : "Default")
    : modelChoices(settings.catalog, settings.model).find(choice => choice.value === settings.model)?.label;
  const unavailable = ko ? "지금은 모델과 권한을 변경할 수 없어요." : "Model and permissions are unavailable during this turn.";
  function sectionProps(key: Section) {
    return { open: section === key, onOpenChange: (open: boolean) => {
      if (!saving && !selectingBrain) setSection(open ? key : undefined);
    } };
  }

  return <Sheet open onOpenChange={open => { if (!open && !saving && !selectingBrain) onClose(); }}>
    <SheetContent aria-describedby={undefined} returnFocus={trigger}>
      <SheetHeader><SheetTitle closeLabel={ko ? "닫기" : "Close"}>{ko ? "에이전트 및 계정" : "Agent & account"}</SheetTitle></SheetHeader>
      <SheetBody>
        <SettingsCard divided>
          <Disclosure {...sectionProps("account")}>
            <DisclosureTrigger asChild>
              <SettingsAction icon={UserRound} detail={section !== "account" && AGENT_NAMES[task.agent] + " · " + (task.sessionControl?.accountName || (ko ? "로컬" : "Local"))}>
                {ko ? "계정" : "Account"}
              </SettingsAction>
            </DisclosureTrigger>
            <DisclosureContent className="pb-3">
              <CodingAccount task={task} busy={busy || selectingBrain} saving={saving} setSaving={setSaving} onClose={onClose} />
              <SettingsSelectRow label={ko ? "대화 계정" : "Chat account"} disabled={busy || saving || selectingBrain} value={brain}
                onValueChange={value => {
                  if (value === "chat" || value === "codex" || value === "claude") selectBrain(value);
                }}>
                <SelectItem value="chat" disabled={task.agent === "antigravity"}>{ko ? "코딩 계정과 동일" : "Same as coding"}</SelectItem>
                <SelectItem value="codex">Codex · Local</SelectItem>
                <SelectItem value="claude">Claude · Local</SelectItem>
              </SettingsSelectRow>
              {brainError && <Feedback state="error">{ko ? "대화 계정을 변경하지 못했어요." : "Couldn’t change the chat account."}</Feedback>}
              {brain === "chat" && task.agent === "antigravity" ? <Feedback state="notice">
                {ko ? "대화에 사용할 로컬 계정을 선택해 주세요." : "Choose a local account for chat."}</Feedback>
                : <p className="text-sm text-muted-foreground">{ko
                  ? "이 기기의 대화와 모든 기기의 백그라운드 검토에 사용해요. 최근 대화와 작업, 기억이 전달돼요."
                  : "This account uses recent messages, projects and memories for chat on this device and background reviews across devices."}</p>}
            </DisclosureContent>
          </Disclosure>
          <Disclosure {...sectionProps("model")}>
            <DisclosureTrigger asChild>
              <SettingsAction icon={Box} detail={section !== "model" && model}>{ko ? "모델" : "Model"}</SettingsAction>
            </DisclosureTrigger>
            <DisclosureContent className="pb-3">
              {!settingsDisabled && <>
                <ModelSetting {...settings} />
                {task.agent !== "antigravity" && <EffortSetting {...settings} />}
              </>}
              <p className="text-sm text-muted-foreground">{settingsDisabled ? unavailable : description}</p>
            </DisclosureContent>
          </Disclosure>
          <Disclosure {...sectionProps("permission")}>
            <DisclosureTrigger asChild>
              <SettingsAction icon={ShieldCheck} detail={section !== "permission" && permissionLabel(task.agent, settings.permission, language)}>
                {ko ? "권한" : "Permissions"}
              </SettingsAction>
            </DisclosureTrigger>
            <DisclosureContent className="pb-3">
              {!settingsDisabled && <PermissionSetting {...settings} />}
              <p className="text-sm text-muted-foreground">{settingsDisabled ? unavailable : description}</p>
              {controls.query.data && <SettingsSwitchRow id="pinky-review" label={ko ? "새 작업 시작 전 승인받기" : "Ask before starting new work"}
                checked={controls.query.data.review} disabled={controls.pending()}
                onCheckedChange={review => controls.act({ type: "policy", review })} />}
              {activityError && <Feedback state="error" retry={{ label: ko ? "다시 시도" : "Retry", busy: controls.query.isFetching, onRetry: () => void controls.query.refetch() }}>
                {ko ? "승인 설정을 불러올 수 없어요." : "Couldn’t load approval settings."}</Feedback>}
            </DisclosureContent>
          </Disclosure>
        </SettingsCard>
      </SheetBody>
    </SheetContent>
  </Sheet>;
}

function CodingAccount({ task, busy, saving, setSaving, onClose }: {
  task: TaskState; busy: boolean; saving: boolean; setSaving(value: boolean): void; onClose(): void;
}) {
  const language = usePinkyLanguage();
  const ko = language === "ko";
  const currentId = task.sessionControl?.accountId ?? "local-" + task.agent;
  const [previousAccountId] = useState(currentId);
  const [agent, setAgent] = useState(task.agent);
  const [selectedId, selectId] = useState<string | undefined>(currentId);
  const accounts = useTaskAccounts();
  const account = accounts.data && taskAccount(accounts.data, agent, task.repoId, selectedId);
  const { switchPinkyAccount } = useTaskOperations(task.taskId);
  const [error, setError] = useState("");
  const unavailable = currentId !== previousAccountId ? (ko ? "계정이 변경됐어요. 선택 창을 다시 열어 주세요." : "The account changed. Reopen the picker.")
    : pinkySwitchUnavailable(task, language);
  async function save() {
    if (!account || saving || busy || unavailable || account.id === currentId) return;
    setSaving(true);
    try {
      await switchPinkyAccount({ agent, accountId: account.id, previousAccountId });
      toast({ title: ko ? `${AGENT_NAMES[agent]} · ${account.name} 계정으로 변경했어요` : "Switched to " + AGENT_NAMES[agent] + " · " + account.name });
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : (ko ? "계정을 변경하지 못했어요." : "Couldn’t switch account.")); setSaving(false); }
  }
  return <>
    <SettingsField>
      <span className="shrink-0">{ko ? "코딩 계정" : "Coding account"}</span>
      <TaskAccountPicker settings={accounts.data} agent={agent} account={account} repoId={task.repoId} selectedId={selectedId}
        disabled={saving || busy} onChoose={(next, id) => { setAgent(next); selectId(id); setError(""); }} />
    </SettingsField>
    {accounts.isError && <Button variant="outline" onClick={() => void accounts.refetch()}>{ko ? "계정 다시 불러오기" : "Retry loading accounts"}</Button>}
    {unavailable && <p role="status">{unavailable}</p>}
    {error && <Feedback state="error">{error}</Feedback>}
    {account && account.id !== currentId && <div className="space-y-2 pb-2 text-sm text-muted-foreground">
      <p>{ko ? "다음 메시지부터 새 계정에 최근 대화가 전달돼요." : "The next message starts a fresh session with recent text from this chat."}</p>
      {agent !== task.agent && <p>{ko ? `${AGENT_NAMES[agent]}의 기본 모델과 ‘${permissionLabel(agent, DEFAULT_PERMISSION[agent], language)}’ 권한을 사용해요.` : `${AGENT_NAMES[agent]} will use its default model and ${permissionLabel(agent, DEFAULT_PERMISSION[agent])} permissions.`}</p>}
      <Button disabled={saving || busy || !!unavailable} onClick={() => void save()}>{ko ? "이 대화에 적용" : "Switch for this chat"}</Button>
    </div>}
  </>;
}
