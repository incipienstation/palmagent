import { ActionFeedback } from "@/design-system/patterns/Feedback";
import { ViewState } from "@/design-system/patterns/ViewState";
import { useReadError } from "@/hooks/useReadError";
import { useState, type RefObject } from "react";
import type { TaskState } from "@palmagent/shared";
import { usePinkyMemory } from "../hooks/remote-operations";
import { usePinkyLanguage } from "../pinky-language";
import { usePinkyBrain } from "../pinky-preference";
import { Button } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { Switch } from "./ui/switch";

export function PinkyMemorySheet({ task, trigger, onClose }: {
  task: TaskState; trigger: RefObject<HTMLButtonElement | null>; onClose(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const [brain] = usePinkyBrain();
  const { state, change } = usePinkyMemory();
  const [confirm, setConfirm] = useState<number>();
  const readError = useReadError(state);
  const data = state.data;
  const selected = data?.research ?? brain;
  const provider = selected === "chat" ? (ko ? "채팅 계정" : "Chat account") : selected === "codex" ? "Codex · Local" : "Claude · Local";
  const unsupported = selected === "chat" && task.agent === "antigravity";
  const memory = ko ? "장기 기억" : "Long-term memory";
  const research = ko ? "프로젝트 아이디어" : "Project ideas";
  const kinds = ko ? { preference: "선호", decision: "결정", knowledge: "지식", commitment: "약속" }
    : { preference: "Preference", decision: "Decision", knowledge: "Knowledge", commitment: "Commitment" };

  return <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent aria-describedby={undefined} returnFocus={trigger}>
      <SheetHeader><SheetTitle>{ko ? "기억" : "Memory"}</SheetTitle></SheetHeader>
      <SheetBody>
        <ViewState compact pending={state.isFetching} loaded={!!data} hasRows={!!data} label={ko ? "기억 불러오는 중" : "Loading memory"}
          error={readError && (ko ? "기억을 불러올 수 없어요." : "Couldn’t load memory.")}
          retry={{ busy: state.isFetching, label: ko ? "다시 시도" : "Retry", onRetry: () => void state.refetch() }} />
        {data && <div className="divide-y text-sm">
            <div className="flex items-center justify-between gap-4 pb-4">
              <div><p className="font-medium">{memory}</p>
                <p className="mt-1 text-muted-foreground">{ko
                  ? "모든 기기에서 Pinky가 기억을 저장하고 선택한 Brain과 공유해요. 꺼도 기존 기억은 남아요."
                  : "Pinky saves notes across devices and shares them with your selected Brain. Turning this off keeps existing notes."}</p></div>
              <Switch aria-label={memory} checked={data.enabled} disabled={change.isPending}
                onCheckedChange={enabled => change.mutate({ type: "memory", enabled })} />
            </div>
            <div className="flex items-center justify-between gap-4 py-4">
              <div><p className="font-medium">{research}</p>
                <p className="mt-1 text-muted-foreground">{ko
                  ? `하루 최대 한 번 ${provider} 사용량을 써서 기억과 최근 작업, 완료 결과를 검토하고 유용한 제안만 채팅으로 보내요.`
                  : `Up to once a day, Pinky uses ${provider} quota to review memories, recent tasks and completed work, then shares useful ideas in chat.`}</p>
                {unsupported ? <p className="mt-1">{ko ? "Brain에서 로컬 계정을 선택해 주세요." : "Choose a local account in Pinky Brain."}</p>
                  : data.research && (!data.enabled || task.pinkyCheckInsPaused) && <p className="mt-1">{ko
                    ? "장기 기억과 프로젝트 소식을 켜면 다시 시작해요." : "Paused until memory and project check-ins are on."}</p>}</div>
              <Switch aria-label={research} checked={!!data.research}
                disabled={change.isPending || !data.research && (unsupported || !data.enabled)}
                onCheckedChange={enabled => change.mutate({ type: "research", brain: enabled ? brain : null })} />
            </div>
            <ActionFeedback pending={change.isPending} error={change.isError && (ko ? "변경하지 못했어요. 다시 시도해 주세요." : "Couldn’t save changes. Try again.")} />
            {!data.notes.length ? <p className="py-4 text-muted-foreground">{ko ? "아직 저장된 기억이 없어요." : "No saved memories yet."}</p>
              : <ul className="divide-y">{data.notes.map(note =>
                <li key={note.id} className="py-3 [overflow-wrap:anywhere]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{[note.space, kinds[note.kind],
                      note.source === "worker" ? (ko ? "작업 결과" : "Work result") : (ko ? "대화" : "Chat"),
                      new Date(note.updatedAt).toLocaleDateString(ko ? "ko" : "en")].filter(Boolean).join(" · ")}</span>
                    {confirm === note.id ? <div className="flex shrink-0">
                      <Button size="sm" variant="ghost" onClick={() => setConfirm(undefined)}>{ko ? "취소" : "Cancel"}</Button>
                      <Button size="sm" variant="ghost" className="text-destructive" pending={change.isPending}
                        onClick={() => change.mutate({ type: "forget", id: note.id })}>{ko ? "삭제" : "Delete"}</Button>
                    </div> : <Button size="sm" variant="ghost" aria-label={(ko ? "잊기 " : "Forget ") + note.topic}
                      onClick={() => setConfirm(note.id)}>{ko ? "잊기" : "Forget"}</Button>}
                  </div>
                  <p>{note.text}</p>
                </li>)}</ul>}
          </div>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
