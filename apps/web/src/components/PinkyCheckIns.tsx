import { useState } from "react";
import { MessageCircle } from "lucide-react";
import type { TaskState } from "@palmagent/shared";
import { usePinkyLanguage } from "../pinky-language";
import { usePinkyBrain } from "../pinky-preference";
import { useTaskOperations, type usePinkyMemory } from "../hooks/remote-operations";
import { SettingsAction } from "./SettingsLayout";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import { toast } from "./ui/toaster";

export function PinkyCheckIns({ task, memory }: { task: TaskState; memory: ReturnType<typeof usePinkyMemory> }) {
  const ko = usePinkyLanguage() === "ko";
  const [brain] = usePinkyBrain();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { setPinkyCheckIns } = useTaskOperations(task.taskId);
  const { state: { data }, change } = memory;
  const title = ko ? "먼저 말 걸기" : "Proactive messages";
  const enabled = !task.pinkyCheckInsPaused;
  const selected = data?.research ?? brain;
  const provider = selected === "chat" ? (ko ? "채팅 계정" : "your chat account") : selected === "codex" ? "Codex · Local" : "Claude · Local";
  const unsupported = selected === "chat" && task.agent === "antigravity";
  const summary = !enabled ? (ko ? "꺼짐" : "Off")
    : !data ? undefined : data.research && data.enabled && !unsupported
      ? (ko ? "소식과 아이디어" : "Updates & ideas") : (ko ? "작업 소식만" : "Updates only");

  // Pausing check-ins already gates reviews on the server. Preserve the account
  // the user approved, even if the current device uses a different Brain.
  async function toggle(next: boolean) {
    setBusy(true);
    try {
      await setPinkyCheckIns(next);
      setExpanded(next && !data?.research);
    } catch {
      toast({ title: ko ? "설정을 변경하지 못했어요. 다시 시도해 주세요." : "Couldn’t change proactive messages. Try again.", variant: "destructive" });
    } finally { setBusy(false); }
  }

  return <div>
    <div className="flex items-center gap-2">
      <SettingsAction className="flex-1" icon={MessageCircle} detail={summary} aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{title}</SettingsAction>
      <Switch aria-label={title} checked={enabled} disabled={busy || change.isPending || (!enabled && !data)}
        onCheckedChange={toggle} />
    </div>
    {expanded && data && <div className="space-y-2 pb-3 text-sm">
      <p className="text-muted-foreground">{ko
        ? "확인이 필요한 작업을 채팅으로 알려줘요. 꺼도 예약한 리마인더와 작업 결과는 계속 받아요."
        : "Pinky flags tasks that need attention. Reminders and work results still arrive when this is off."}</p>
      {!data.enabled ? <p>{ko ? "아이디어를 받으려면 고급 설정에서 장기 기억을 켜 주세요." : "Enable long-term memory under Advanced to receive ideas."}</p>
        : unsupported ? <p>{ko ? "아이디어를 받으려면 고급 설정에서 로컬 계정을 선택해 주세요." : "Select a local account under Advanced for ideas."}</p>
        : <p>{ko
          ? `아이디어를 받으면 하루 최대 한 번 ${provider} 사용량으로 기억과 최근 작업, 완료 결과를 검토해요.`
          : `For ideas, Pinky uses ${provider} quota up to once a day to review memories, recent tasks and completed work.`}</p>}
      {(data.research || (enabled && data.enabled && !unsupported)) && <Button size="sm" variant="outline"
        pending={change.isPending} disabled={busy} onClick={() => change.mutate({ type: "research", brain: data.research ? null : brain })}>
        {data.research ? (ko ? "아이디어 끄기" : "Stop ideas") : (ko ? "아이디어도 받기" : "Include ideas")}
      </Button>}
    </div>}
  </div>;
}
