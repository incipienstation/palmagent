import { useRef, useState, type RefObject } from "react";
import { Brain, Info, ListTree, SlidersHorizontal, UserRound } from "lucide-react";
import { AGENT_NAMES, isClosedTaskStatus, isPinkyHome, type TaskState } from "@palmagent/shared";
import { ActionFeedback, Feedback } from "@/design-system/patterns/Feedback";
import { useReadError } from "@/hooks/useReadError";
import { usePinkyMemory } from "../hooks/remote-operations";
import { usePinkyBrain } from "../pinky-preference";
import { usePinkyLanguage } from "../pinky-language";
import { AgentSettings, type AgentSettingsProps } from "./AgentSettings";
import type { ActivityControls } from "./PinkyActivity";
import { SettingsAction, SettingsCard, SettingsGroup, SettingsSelectRow, SettingsSwitchRow } from "./SettingsLayout";
import { SelectItem } from "./ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

export function PinkySettings({ task, trigger, controls, settings, settingsDisabled, description, busy,
  onClose, onAccount, onDetails, onRecords }: {
  task: TaskState; trigger: RefObject<HTMLButtonElement | null>; controls: ActivityControls;
  settings: AgentSettingsProps; settingsDisabled: boolean; description: string; busy: boolean;
  onClose(): void; onAccount(): void; onDetails(): void; onRecords(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const [brain, selectBrain, selectingBrain, brainError] = usePinkyBrain();
  const [advanced, setAdvanced] = useState(false);
  const closed = isClosedTaskStatus(task.status);
  const home = isPinkyHome(task.taskId);
  const { state, change } = usePinkyMemory(home && advanced);
  const readError = useReadError(state);
  const activityError = useReadError(controls.query);
  const leaving = useRef(false);
  function open(next: () => void) {
    leaving.current = true;
    next();
  }
  const account = task.sessionControl?.accountName || (ko ? "로컬" : "Local");
  const retry = ko ? "다시 시도" : "Retry";

  return <Sheet open onOpenChange={value => { if (!value) onClose(); }}>
    <SheetContent aria-describedby={undefined} returnFocus={() => leaving.current ? null : trigger.current}>
      <SheetHeader><SheetTitle closeLabel={ko ? "닫기" : "Close"}>{ko ? "Pinky 설정" : "Pinky settings"}</SheetTitle></SheetHeader>
      <SheetBody className="space-y-4">
        <SettingsCard divided>
          <SettingsAction icon={UserRound} disabled={busy || closed} onClick={() => open(onAccount)}
            detail={AGENT_NAMES[task.agent] + " · " + account}>{ko ? "에이전트 및 계정" : "Agent & account"}</SettingsAction>
          <SettingsAction icon={SlidersHorizontal} aria-expanded={advanced}
            onClick={() => setAdvanced(!advanced)}>{ko ? "고급 설정" : "Advanced"}</SettingsAction>
        </SettingsCard>
        {home && readError && <Feedback state="error" retry={{ label: retry, busy: state.isFetching, onRetry: () => void state.refetch() }}>
          {ko ? "기억 설정을 불러올 수 없어요." : "Couldn’t load memory settings."}</Feedback>}
        <ActionFeedback pending={change.isPending} error={change.isError && (ko ? "변경하지 못했어요. 다시 시도해 주세요." : "Couldn’t save changes. Try again.")} />
        {advanced && <>
          {!closed && <SettingsGroup label={ko ? "대화" : "Chat"}>
            <SettingsCard divided>
              <SettingsSelectRow label="Pinky Brain" icon={Brain} disabled={busy || selectingBrain} value={brain}
                onValueChange={value => {
                  if (value === "chat" || value === "codex" || value === "claude") selectBrain(value);
                }}>
                <SelectItem value="chat" disabled={task.agent === "antigravity"}>{ko ? "채팅 계정 사용" : "Use chat account"}</SelectItem>
                <SelectItem value="codex">Codex · Local</SelectItem>
                <SelectItem value="claude">Claude · Local</SelectItem>
              </SettingsSelectRow>
              {home && state.data && <SettingsSwitchRow id="pinky-memory" label={ko ? "장기 기억" : "Long-term memory"}
                checked={state.data.enabled} disabled={change.isPending}
                description={ko ? "끄면 기존 기억은 보관하고 새 기억 저장과 회상을 멈춰요."
                  : "Turning this off keeps existing notes and pauses saving and recall."}
                onCheckedChange={enabled => change.mutate({ type: "memory", enabled })} />}
            </SettingsCard>
            {brainError && <Feedback state="error">{ko ? "Brain 계정을 변경하지 못했어요." : "Couldn’t change the Brain account."}</Feedback>}
            {brain === "chat" && task.agent === "antigravity" && <Feedback state="notice">
              {ko ? "Brain에 사용할 로컬 계정을 선택해 주세요." : "Choose a local account for Brain."}</Feedback>}
            <p className="text-sm text-muted-foreground">{ko
              ? "선택한 Brain이 이 기기의 대화와 백그라운드 검토를 맡아요. 최근 대화와 작업, 켜 둔 기억을 참고해요."
              : "The selected Brain handles chat on this device and background reviews across devices using recent messages, projects and enabled memories."}</p>
          </SettingsGroup>}
          {!closed && <SettingsGroup label={ko ? "모델 및 권한" : "Model & permissions"}>
            {settingsDisabled ? <p className="text-sm text-muted-foreground">{ko
              ? "지금은 모델과 권한을 변경할 수 없어요." : "Model and permissions are unavailable during this turn."}</p>
              : <><AgentSettings {...settings} /><p className="text-sm text-muted-foreground">{description}</p></>}
            {controls.query.data && <SettingsSwitchRow id="pinky-review"
              label={ko ? "새 작업 시작 전 승인받기" : "Ask before starting new work"}
              checked={controls.query.data.review} disabled={controls.pending()}
              onCheckedChange={review => controls.act({ type: "policy", review })} />}
            {activityError && <Feedback state="error" retry={{ label: retry, busy: controls.query.isFetching, onRetry: () => void controls.query.refetch() }}>
              {ko ? "승인 설정을 불러올 수 없어요." : "Couldn’t load approval settings."}</Feedback>}
          </SettingsGroup>}
          <SettingsGroup label={ko ? "진단" : "Diagnostics"}>
            <SettingsCard divided>
              <SettingsAction icon={Info} onClick={() => open(onDetails)}>{ko ? "세션 정보" : "Session details"}</SettingsAction>
              <SettingsAction icon={ListTree} onClick={() => open(onRecords)}>{ko ? "실행 기록" : "Execution records"}</SettingsAction>
            </SettingsCard>
          </SettingsGroup>
        </>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
